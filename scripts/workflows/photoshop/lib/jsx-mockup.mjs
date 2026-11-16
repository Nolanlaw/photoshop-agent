import {
  JSX_COMMON_HELPERS,
  buildEnvelope4x4Mesh,
  jsxLiteral,
  toExtendScriptPath,
} from './jsx-common.mjs';

/**
 * 1) Inspect native target document path, doc ID, bit depth, layer stack, and Smart Object warp/bevel metadata.
 */
export function buildInspectDocumentJsx(cfg) {
  const payload = {
    templatePath: toExtendScriptPath(cfg.template_path),
    expectedDocumentId: cfg.expected_document_id,
    expectedDocumentName: cfg.expected_document_name,
    layerName: cfg.layer_name,
  };
  return `// Fixed template: photoshop-capability/inspect
(function () {
${JSX_COMMON_HELPERS}
  var CFG = ${jsxLiteral(payload)};
  var env = __ps_beginEnv();
  var opened = null;
  try {
    var psVersion = __ps_assertPs268();
    opened = __ps_openOrMatchDocument({
      targetPath: CFG.templatePath,
      expectedDocumentId: CFG.expectedDocumentId,
      expectedDocumentName: CFG.expectedDocumentName
    });
    var doc = opened.doc;
    var docMeta = __ps_docInfo(doc);
    var layers = __ps_collectLayerSummary(doc, 0);
    var smartObjectMeta = null;
    if (CFG.layerName) {
      var targetLayer = __ps_selectLayerByName(doc, CFG.layerName);
      smartObjectMeta = __ps_inspectSmartObjectMeta(targetLayer);
    }
    return __ps_jsonStringify({
      ok: true,
      command: 'inspect',
      ps_version: psVersion,
      opened_fresh: opened.openedFresh,
      document: docMeta,
      layer_count: layers.length,
      layers: layers,
      target_layer: smartObjectMeta
    });
  } catch (err) {
    return __ps_jsonStringify({
      ok: false,
      command: 'inspect',
      error: String(err && err.message ? err.message : err)
    });
  } finally {
    if (opened && opened.openedFresh && opened.doc) {
      try { opened.doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {}
    }
    __ps_endEnv(env);
  }
})();
`;
}

/**
 * 2) Batch Smart Object Mockup Replace with:
 *    - Target path/doc identity guard
 *    - Duplicate non-destructive working copy per SKU (never saves master PSD)
 *    - Two warp/bevel-preserving swap strategies (`preserve_container_place` edits inside embedded PSB at original W0xH0;
 *      `direct_replace_strict` uses native placedLayerReplaceContents only when pixel sizes match within tolerance)
 *    - Editable PSD Save-As + preview JPEG/PNG export
 *    - Reopen verification of each saved PSD (path, layer kind, user mask, bevel/effects, smartObjectMore warp persistence)
 *    - Per-SKU reconciliation ledger on partial failures
 */
export function buildBatchMockupReplaceJsx(cfg) {
  const payload = {
    templatePath: toExtendScriptPath(cfg.template_psd_path),
    expectedDocumentId: cfg.expected_document_id,
    expectedDocumentName: cfg.expected_document_name,
    smartObjectLayerName: cfg.smart_object_layer_name,
    swapStrategy: cfg.swap_strategy,
    fitMode: cfg.fit_mode,
    dimensionTolerancePx: cfg.dimension_tolerance_px,
    previewFormat: cfg.preview_format,
    previewQuality: cfg.preview_quality,
    maxPreviewDimPx: cfg.max_preview_dimension_px,
    verifyReopen: Boolean(cfg.verify_reopen),
    continueOnItemError: Boolean(cfg.continue_on_item_error),
    closeTemplateWithoutSaving: Boolean(cfg.close_template_without_saving),
    items: cfg.items.map((item) => ({
      sku: item.sku,
      assetPath: toExtendScriptPath(item.asset_path),
      outputPsdPath: toExtendScriptPath(item.output_psd_path),
      previewPath: toExtendScriptPath(item.preview_path),
    })),
  };

  return `// Fixed template: photoshop-capability/mockup-batch
(function () {
${JSX_COMMON_HELPERS}
  var CFG = ${jsxLiteral(payload)};

  function __fitActiveLayerInCanvas(doc, targetW, targetH, fitMode) {
    var lyr = doc.activeLayer;
    var b = lyr.bounds;
    var curW = b[2].as('px') - b[0].as('px');
    var curH = b[3].as('px') - b[1].as('px');
    if (curW <= 0 || curH <= 0) {
      throw new Error('ASSET_EMPTY_BOUNDS: placed layer has zero area');
    }
    var sx = 100;
    var sy = 100;
    if (fitMode === 'stretch') {
      sx = (targetW / curW) * 100;
      sy = (targetH / curH) * 100;
    } else if (fitMode === 'contain') {
      var sContain = Math.min(targetW / curW, targetH / curH) * 100;
      sx = sContain;
      sy = sContain;
    } else {
      var sCover = Math.max(targetW / curW, targetH / curH) * 100;
      sx = sCover;
      sy = sCover;
    }
    lyr.resize(sx, sy, AnchorPosition.MIDDLECENTER);
    b = lyr.bounds;
    var cx = (b[0].as('px') + b[2].as('px')) / 2;
    var cy = (b[1].as('px') + b[3].as('px')) / 2;
    lyr.translate(targetW / 2 - cx, targetH / 2 - cy);
  }

  function __placeImageInsideActiveDoc(assetPath) {
    var desc = new ActionDescriptor();
    desc.putPath(__c2t('null'), new File(assetPath));
    desc.putEnumerated(__c2t('FTcs'), __c2t('QCSt'), __c2t('Qcsa'));
    var offsetDesc = new ActionDescriptor();
    offsetDesc.putUnitDouble(__c2t('Hrzn'), __c2t('#Pxl'), 0);
    offsetDesc.putUnitDouble(__c2t('Vrtc'), __c2t('#Pxl'), 0);
    desc.putObject(__c2t('Ofst'), __c2t('Ofst'), offsetDesc);
    executeAction(__c2t('Plc '), desc, DialogModes.NO);
  }

  function __swapViaEmbeddedContainer(workDoc, soLayer, assetPath, fitMode) {
    workDoc.activeLayer = soLayer;
    var openCountBefore = app.documents.length;
    executeAction(__s2t('placedLayerEditContents'), new ActionDescriptor(), DialogModes.NO);
    if (app.documents.length <= openCountBefore) {
      throw new Error('SMART_OBJECT_EDIT_FAILED: embedded PSB did not open');
    }
    var innerDoc = app.activeDocument;
    var innerW = innerDoc.width.as('px');
    var innerH = innerDoc.height.as('px');
    try {
      for (var i = 0; i < innerDoc.layers.length; i++) {
        try { innerDoc.layers[i].visible = false; } catch (e) {}
      }
      __placeImageInsideActiveDoc(assetPath);
      innerDoc.activeLayer.name = '__Replaced_SKU_Art';
      __fitActiveLayerInCanvas(innerDoc, innerW, innerH, fitMode);
      // PNG/JPEG-backed embedded Smart Objects cannot save multiple layers; flatten inside dup PSB/asset before closing
      var innerName = String(innerDoc.name || '').toLowerCase();
      if (!/[.](psb|psd|tif|tiff)$/.test(innerName)) {
        try { innerDoc.flatten(); } catch (e) {}
      }
      innerDoc.close(SaveOptions.SAVECHANGES);
    } catch (innerErr) {
      try { innerDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {}
      throw innerErr;
    }
    app.activeDocument = workDoc;
    return {
      method: 'preserve_container_place',
      embedded_canvas_px: [Math.round(innerW), Math.round(innerH)]
    };
  }

  function __swapDirectStrict(workDoc, soLayer, assetPath, beforeMeta, tolPx) {
    var probeDoc = app.open(new File(assetPath));
    var aW = probeDoc.width.as('px');
    var aH = probeDoc.height.as('px');
    probeDoc.close(SaveOptions.DONOTSAVECHANGES);
    app.activeDocument = workDoc;
    workDoc.activeLayer = soLayer;

    var expectedSize = beforeMeta.smart_object_more && beforeMeta.smart_object_more.size
      ? beforeMeta.smart_object_more.size
      : null;
    if (expectedSize && expectedSize.width && expectedSize.height) {
      if (Math.abs(aW - expectedSize.width) > tolPx || Math.abs(aH - expectedSize.height) > tolPx) {
        throw new Error(
          'DIMENSION_MISMATCH_STRICT: asset is ' + Math.round(aW) + 'x' + Math.round(aH) +
          ' but embedded Smart Object expects ' + Math.round(expectedSize.width) + 'x' + Math.round(expectedSize.height) +
          ' (direct replace would alter warp registration; switch to preserve_container_place)'
        );
      }
    }
    var desc = new ActionDescriptor();
    desc.putPath(__c2t('null'), new File(assetPath));
    executeAction(__s2t('placedLayerReplaceContents'), desc, DialogModes.NO);
    return {
      method: 'direct_replace_strict',
      asset_px: [Math.round(aW), Math.round(aH)],
      embedded_canvas_px: expectedSize ? [Math.round(expectedSize.width), Math.round(expectedSize.height)] : null
    };
  }

  function __comparePreservation(beforeMeta, afterMeta) {
    var bSom = beforeMeta.smart_object_more || {};
    var aSom = afterMeta.smart_object_more || {};
    var bWarp = bSom.warp || {};
    var aWarp = aSom.warp || {};
    var warpStyleMatch = (bWarp.warp_style || null) === (aWarp.warp_style || null);
    var meshCountMatch = (bWarp.mesh_point_count || 0) === (aWarp.mesh_point_count || 0);
    var maxMeshDrift = 0;
    if (bWarp.mesh_points && aWarp.mesh_points && bWarp.mesh_points.length === aWarp.mesh_points.length) {
      for (var i = 0; i < bWarp.mesh_points.length; i++) {
        var dx = Math.abs(bWarp.mesh_points[i][0] - aWarp.mesh_points[i][0]);
        var dy = Math.abs(bWarp.mesh_points[i][1] - aWarp.mesh_points[i][1]);
        if (dx > maxMeshDrift) maxMeshDrift = dx;
        if (dy > maxMeshDrift) maxMeshDrift = dy;
      }
    }
    var maskPreserved = (beforeMeta.has_user_mask === afterMeta.has_user_mask);
    var bevelPreserved = (beforeMeta.has_bevel_emboss === afterMeta.has_bevel_emboss);
    return {
      smart_object_kind: String(afterMeta.kind),
      user_mask_preserved: maskPreserved,
      bevel_emboss_preserved: bevelPreserved,
      layer_effects_preserved: (beforeMeta.has_layer_effects === afterMeta.has_layer_effects),
      warp_style_before: bWarp.warp_style || null,
      warp_style_after: aWarp.warp_style || null,
      warp_style_preserved: warpStyleMatch,
      mesh_point_count_preserved: meshCountMatch,
      max_mesh_point_drift_px: Number(maxMeshDrift.toFixed(3)),
      non_affine_transform_after: aSom.non_affine_transform || null
    };
  }

  var env = __ps_beginEnv();
  var templateOpened = null;
  var results = [];
  var okCount = 0;
  var failCount = 0;
  try {
    var psVersion = __ps_assertPs268();
    templateOpened = __ps_openOrMatchDocument({
      targetPath: CFG.templatePath,
      expectedDocumentId: CFG.expectedDocumentId,
      expectedDocumentName: CFG.expectedDocumentName
    });
    var masterDoc = templateOpened.doc;
    var masterInfo = __ps_docInfo(masterDoc);
    var baseSoLayer = __ps_selectLayerByName(masterDoc, CFG.smartObjectLayerName);
    if (baseSoLayer.kind !== LayerKind.SMARTOBJECT) {
      throw new Error('TARGET_NOT_SMART_OBJECT: ' + CFG.smartObjectLayerName + ' is ' + String(baseSoLayer.kind));
    }
    var beforeMeta = __ps_inspectSmartObjectMeta(baseSoLayer);

    for (var idx = 0; idx < CFG.items.length; idx++) {
      var item = CFG.items[idx];
      var workDoc = null;
      var reopenDoc = null;
      var rec = {
        sku: item.sku,
        asset_path: item.assetPath,
        output_psd_path: item.outputPsdPath,
        preview_path: item.previewPath,
        status: 'pending',
        swap_detail: null,
        reopen_verified: false,
        preservation: null,
        error: null
      };
      try {
        var assetFile = new File(item.assetPath);
        if (!assetFile.exists) {
          throw new Error('MISSING_ASSET_FILE: ' + item.assetPath);
        }
        __ps_assertDistinctPath(CFG.templatePath, item.outputPsdPath, 'SKU output PSD cannot equal template');
        __ps_assertDistinctPath(item.assetPath, item.outputPsdPath, 'SKU output PSD cannot equal asset');

        app.activeDocument = masterDoc;
        // Duplicate full unflattened layer stack so master template stays untouched
        workDoc = masterDoc.duplicate('__work_sku_' + item.sku, false);
        app.activeDocument = workDoc;
        var workSo = __ps_selectLayerByName(workDoc, CFG.smartObjectLayerName);
        if (CFG.swapStrategy === 'direct_replace_strict') {
          rec.swap_detail = __swapDirectStrict(workDoc, workSo, item.assetPath, beforeMeta, CFG.dimensionTolerancePx);
        } else {
          rec.swap_detail = __swapViaEmbeddedContainer(workDoc, workSo, item.assetPath, CFG.fitMode);
        }

        rec.output_psd_path = __ps_saveAsPsd(workDoc, item.outputPsdPath, CFG.templatePath);
        rec.preview_path = __ps_exportPreview(
          workDoc,
          item.previewPath,
          CFG.previewFormat,
          CFG.previewQuality,
          CFG.maxPreviewDimPx,
          CFG.templatePath
        );
        workDoc.close(SaveOptions.DONOTSAVECHANGES);
        workDoc = null;

        if (CFG.verifyReopen) {
          reopenDoc = app.open(new File(rec.output_psd_path));
          var reopenedInfo = __ps_docInfo(reopenDoc);
          var reopenedSo = __ps_selectLayerByName(reopenDoc, CFG.smartObjectLayerName);
          if (reopenedSo.kind !== LayerKind.SMARTOBJECT) {
            throw new Error('REOPEN_CHECK_FAILED: Smart Object lost on ' + rec.output_psd_path);
          }
          var afterMeta = __ps_inspectSmartObjectMeta(reopenedSo);
          var pres = __comparePreservation(beforeMeta, afterMeta);
          rec.preservation = pres;
          rec.reopened_document_id = reopenedInfo.id;
          if (!pres.user_mask_preserved || !pres.bevel_emboss_preserved || !pres.warp_style_preserved || pres.max_mesh_point_drift_px > 1.0) {
            throw new Error(
              'PRESERVATION_DRIFT_ON_REOPEN: mask=' + pres.user_mask_preserved +
              ', bevel=' + pres.bevel_emboss_preserved +
              ', warp=' + pres.warp_style_preserved +
              ', meshDriftPx=' + pres.max_mesh_point_drift_px
            );
          }
          rec.reopen_verified = true;
          reopenDoc.close(SaveOptions.DONOTSAVECHANGES);
          reopenDoc = null;
        }
        rec.status = 'verified';
        okCount++;
      } catch (itemErr) {
        rec.status = 'failed';
        rec.error = String(itemErr && itemErr.message ? itemErr.message : itemErr);
        failCount++;
        if (workDoc) { try { workDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {} }
        if (reopenDoc) { try { reopenDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {} }
        results.push(rec);
        if (!CFG.continueOnItemError) break;
        continue;
      }
      results.push(rec);
    }

    return __ps_jsonStringify({
      ok: failCount === 0,
      partial_failure: okCount > 0 && failCount > 0,
      command: 'mockup-batch',
      ps_version: psVersion,
      template_document: masterInfo,
      template_before_meta: beforeMeta,
      total_items: CFG.items.length,
      verified_count: okCount,
      failed_count: failCount,
      items: results
    });
  } catch (fatal) {
    return __ps_jsonStringify({
      ok: false,
      command: 'mockup-batch',
      verified_count: okCount,
      failed_count: failCount,
      items: results,
      error: String(fatal && fatal.message ? fatal.message : fatal)
    });
  } finally {
    if (templateOpened && templateOpened.openedFresh && CFG.closeTemplateWithoutSaving && templateOpened.doc) {
      try { templateOpened.doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {}
    }
    __ps_endEnv(env);
  }
})();
`;
}

/**
 * 3) Build an editable packaging mockup from local base photo + reference quad + AM perspective/warp + layered highlight/shadow.
 */
export function buildQuadMockupBuilderJsx(cfg) {
  // Precompute normalized mesh ratios when normalized, or exact pixel mesh when pixels are already passed.
  const unitQuad = {
    tl: cfg.quad.tl,
    tr: cfg.quad.tr,
    br: cfg.quad.br,
    bl: cfg.quad.bl,
  };
  let precomputedPixelMesh = null;
  if (cfg.quad.coord_space === 'pixels') {
    precomputedPixelMesh = buildEnvelope4x4Mesh(unitQuad, cfg.curvature);
  }

  const payload = {
    baseImagePath: toExtendScriptPath(cfg.base_image_path),
    labelImagePath: cfg.label_image_path ? toExtendScriptPath(cfg.label_image_path) : null,
    outputPsdPath: toExtendScriptPath(cfg.output_psd_path),
    previewPath: toExtendScriptPath(cfg.preview_path),
    smartObjectLayerName: cfg.smart_object_layer_name,
    quad: cfg.quad,
    precomputedPixelMesh,
    warpCandidate: cfg.warp_candidate,
    curvature: cfg.curvature,
    shading: cfg.shading,
    maxPreviewDimPx: cfg.max_preview_dimension_px,
    verifyReopen: Boolean(cfg.verify_reopen),
  };

  return `// Fixed template: photoshop-capability/mockup-quad
(function () {
${JSX_COMMON_HELPERS}
  var CFG = ${jsxLiteral(payload)};

  function __solveHomographyAndMesh(quadPx, curv) {
    var src = [[0,0],[1,0],[1,1],[0,1]];
    var dst = [quadPx.tl, quadPx.tr, quadPx.br, quadPx.bl];
    var A = [];
    var b = [];
    var i, r, c, j;
    for (i = 0; i < 4; i++) {
      var u = src[i][0], v = src[i][1];
      var x = dst[i][0], y = dst[i][1];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
      b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
      b.push(y);
    }
    for (c = 0; c < 8; c++) {
      var piv = c;
      var maxV = Math.abs(A[c][c]);
      for (r = c + 1; r < 8; r++) {
        if (Math.abs(A[r][c]) > maxV) { maxV = Math.abs(A[r][c]); piv = r; }
      }
      if (maxV < 1e-10) throw new Error('DEGENERATE_QUAD');
      if (piv !== c) {
        var tmpA = A[c]; A[c] = A[piv]; A[piv] = tmpA;
        var tmpB = b[c]; b[c] = b[piv]; b[piv] = tmpB;
      }
      var diag = A[c][c];
      for (j = c; j < 8; j++) A[c][j] /= diag;
      b[c] /= diag;
      for (r = 0; r < 8; r++) {
        if (r === c) continue;
        var f = A[r][c];
        for (j = c; j < 8; j++) A[r][j] -= f * A[c][j];
        b[r] -= f * b[c];
      }
    }
    var topDx = quadPx.tr[0] - quadPx.tl[0], topDy = quadPx.tr[1] - quadPx.tl[1];
    var topLen = Math.sqrt(topDx * topDx + topDy * topDy) || 1;
    var topNx = -topDy / topLen, topNy = topDx / topLen;
    var leftDx = quadPx.bl[0] - quadPx.tl[0], leftDy = quadPx.bl[1] - quadPx.tl[1];
    var leftLen = Math.sqrt(leftDx * leftDx + leftDy * leftDy) || 1;
    var sideNx = leftDy / leftLen, sideNy = -leftDx / leftLen;

    var mesh = [];
    for (r = 0; r < 4; r++) {
      var vv = r / 3;
      for (c = 0; c < 4; c++) {
        var uu = c / 3;
        var denom = b[6] * uu + b[7] * vv + 1;
        var px = (b[0] * uu + b[1] * vv + b[2]) / denom;
        var py = (b[3] * uu + b[4] * vv + b[5]) / denom;
        if (c === 1 || c === 2) {
          var sag = ((1 - vv) * curv.top_sag_px + vv * curv.bottom_sag_px) * (4 / 3);
          px += topNx * sag;
          py += topNy * sag;
        }
        if (r === 1 || r === 2) {
          var bulge = ((1 - uu) * curv.left_bulge_px + uu * curv.right_bulge_px) * (4 / 3);
          px += sideNx * bulge;
          py += sideNy * bulge;
        }
        mesh.push([px, py]);
      }
    }
    return mesh;
  }

  function __fitActiveLayerToBox(layer, boxL, boxT, boxR, boxB) {
    var b = layer.bounds;
    var curW = b[2].as('px') - b[0].as('px');
    var curH = b[3].as('px') - b[1].as('px');
    var targetW = Math.max(8, boxR - boxL);
    var targetH = Math.max(8, boxB - boxT);
    layer.resize((targetW / curW) * 100, (targetH / curH) * 100, AnchorPosition.MIDDLECENTER);
    b = layer.bounds;
    var cx = (b[0].as('px') + b[2].as('px')) / 2;
    var cy = (b[1].as('px') + b[3].as('px')) / 2;
    layer.translate((boxL + boxR) / 2 - cx, (boxT + boxB) / 2 - cy);
  }

  function __applyCustomEnvelope4x4AM(layer, mesh16) {
    var b = layer.bounds;
    var bLeft = b[0].as('px'), bTop = b[1].as('px'), bRight = b[2].as('px'), bBottom = b[3].as('px');
    var desc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putEnumerated(__c2t('Lyr '), __c2t('Ordn'), __c2t('Trgt'));
    desc.putReference(__c2t('null'), ref);
    desc.putEnumerated(__s2t('freeTransformCenterState'), __s2t('quadCenterState'), __c2t('Qcsa'));

    var warpDesc = new ActionDescriptor();
    warpDesc.putEnumerated(__s2t('warpStyle'), __s2t('warpStyle'), __s2t('warpCustom'));
    warpDesc.putDouble(__s2t('warpValue'), 0);
    warpDesc.putDouble(__s2t('warpPerspective'), 0);
    warpDesc.putDouble(__s2t('warpPerspectiveOther'), 0);
    warpDesc.putEnumerated(__s2t('warpRotate'), __s2t('orientation'), __s2t('horizontal'));

    var rectDesc = new ActionDescriptor();
    rectDesc.putUnitDouble(__c2t('Top '), __c2t('#Pxl'), bTop);
    rectDesc.putUnitDouble(__c2t('Left'), __c2t('#Pxl'), bLeft);
    rectDesc.putUnitDouble(__c2t('Btom'), __c2t('#Pxl'), bBottom);
    rectDesc.putUnitDouble(__c2t('Rght'), __c2t('#Pxl'), bRight);
    warpDesc.putObject(__s2t('bounds'), __c2t('Rctn'), rectDesc);
    warpDesc.putInteger(__s2t('uOrder'), 4);
    warpDesc.putInteger(__s2t('vOrder'), 4);

    var envDesc = new ActionDescriptor();
    var mpList = new ActionList();
    for (var i = 0; i < mesh16.length; i++) {
      var pt = new ActionDescriptor();
      pt.putUnitDouble(__c2t('Hrzn'), __c2t('#Pxl'), mesh16[i][0]);
      pt.putUnitDouble(__c2t('Vrtc'), __c2t('#Pxl'), mesh16[i][1]);
      mpList.putObject(__s2t('rationalPoint'), pt);
    }
    envDesc.putList(__s2t('meshPoints'), mpList);
    warpDesc.putObject(__s2t('customEnvelopeWarp'), __s2t('customEnvelopeWarp'), envDesc);

    desc.putObject(__s2t('warp'), __s2t('warp'), warpDesc);
    executeAction(__s2t('transform'), desc, DialogModes.NO);
  }

  function __applyCylinderPresetAM(layer, bendPct) {
    var b = layer.bounds;
    var desc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putEnumerated(__c2t('Lyr '), __c2t('Ordn'), __c2t('Trgt'));
    desc.putReference(__c2t('null'), ref);
    desc.putEnumerated(__s2t('freeTransformCenterState'), __s2t('quadCenterState'), __c2t('Qcsa'));

    var warpDesc = new ActionDescriptor();
    warpDesc.putEnumerated(__s2t('warpStyle'), __s2t('warpStyle'), __s2t('warpCylinder'));
    warpDesc.putDouble(__s2t('warpValue'), bendPct);
    warpDesc.putDouble(__s2t('warpPerspective'), 0);
    warpDesc.putDouble(__s2t('warpPerspectiveOther'), 0);
    warpDesc.putEnumerated(__s2t('warpRotate'), __s2t('orientation'), __s2t('horizontal'));

    var rectDesc = new ActionDescriptor();
    rectDesc.putUnitDouble(__c2t('Top '), __c2t('#Pxl'), b[1].as('px'));
    rectDesc.putUnitDouble(__c2t('Left'), __c2t('#Pxl'), b[0].as('px'));
    rectDesc.putUnitDouble(__c2t('Btom'), __c2t('#Pxl'), b[3].as('px'));
    rectDesc.putUnitDouble(__c2t('Rght'), __c2t('#Pxl'), b[2].as('px'));
    warpDesc.putObject(__s2t('bounds'), __c2t('Rctn'), rectDesc);
    desc.putObject(__s2t('warp'), __s2t('warp'), warpDesc);
    executeAction(__s2t('transform'), desc, DialogModes.NO);
  }

  function __applyBevelStyleAM(sizePx, depthPct) {
    var desc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putProperty(__c2t('Prpr'), __c2t('Lefx'));
    ref.putEnumerated(__c2t('Lyr '), __c2t('Ordn'), __c2t('Trgt'));
    desc.putReference(__c2t('null'), ref);

    var lefx = new ActionDescriptor();
    lefx.putUnitDouble(__c2t('Scl '), __c2t('#Prc'), 100);
    var ebbl = new ActionDescriptor();
    ebbl.putBoolean(__c2t('enab'), true);
    ebbl.putEnumerated(__c2t('bvlS'), __c2t('BESl'), __c2t('InrB'));
    ebbl.putEnumerated(__c2t('bvlT'), __c2t('bvlT'), __c2t('SfBL'));
    ebbl.putUnitDouble(__c2t('srgR'), __c2t('#Prc'), depthPct);
    ebbl.putEnumerated(__c2t('bvlD'), __c2t('BESs'), __c2t('In  '));
    ebbl.putUnitDouble(__c2t('blur'), __c2t('#Pxl'), sizePx);
    ebbl.putUnitDouble(__c2t('Sftn'), __c2t('#Pxl'), 2);
    ebbl.putUnitDouble(__c2t('lagl'), __c2t('#Ang'), 120);
    ebbl.putUnitDouble(__c2t('Lald'), __c2t('#Ang'), 30);
    ebbl.putBoolean(__c2t('uglg'), true);
    ebbl.putEnumerated(__c2t('hglM'), __c2t('BlnM'), __c2t('Scrn'));
    ebbl.putUnitDouble(__c2t('hglO'), __c2t('#Prc'), 55);
    ebbl.putEnumerated(__c2t('sdwM'), __c2t('BlnM'), __c2t('Mltp'));
    ebbl.putUnitDouble(__c2t('sdwO'), __c2t('#Prc'), 45);
    lefx.putObject(__c2t('ebbl'), __c2t('ebbl'), ebbl);
    desc.putObject(__c2t('T   '), __c2t('Lefx'), lefx);
    executeAction(__c2t('setd'), desc, DialogModes.NO);
  }

  function __createPlaceholderSmartObject(doc, layerName, wPx, hPx) {
    var art = doc.artLayers.add();
    art.name = '__Label_Placeholder_Canvas';
    doc.activeLayer = art;
    doc.selection.select([[0,0],[wPx,0],[wPx,hPx],[0,hPx]], SelectionType.REPLACE, 0, false);
    var c = new SolidColor();
    c.rgb.red = 232; c.rgb.green = 230; c.rgb.blue = 224;
    doc.selection.fill(c, ColorBlendMode.NORMAL, 100, false);
    doc.selection.deselect();
    executeAction(__s2t('newPlacedLayer'), new ActionDescriptor(), DialogModes.NO);
    doc.activeLayer.name = layerName;
    return doc.activeLayer;
  }

  var env = __ps_beginEnv();
  var srcDoc = null;
  var workDoc = null;
  var reopenDoc = null;
  try {
    var psVersion = __ps_assertPs268();
    __ps_assertDistinctPath(CFG.baseImagePath, CFG.outputPsdPath, 'Output PSD must differ from base image');
    var baseFile = new File(CFG.baseImagePath);
    if (!baseFile.exists) throw new Error('MISSING_BASE_IMAGE: ' + CFG.baseImagePath);

    srcDoc = app.open(baseFile);
    var wPx = srcDoc.width.as('px');
    var hPx = srcDoc.height.as('px');
    workDoc = srcDoc.duplicate('__mockup_build_tmp', false);
    srcDoc.close(SaveOptions.DONOTSAVECHANGES);
    srcDoc = null;
    app.activeDocument = workDoc;
    if (workDoc.mode !== DocumentMode.RGB) {
      workDoc.changeMode(ChangeMode.RGB);
    }

    // Normalize background into unlocked Base_Photo layer so duplicates & ordering work reliably
    var baseLyr = workDoc.layers[workDoc.layers.length - 1];
    if (baseLyr.isBackgroundLayer) {
      baseLyr.isBackgroundLayer = false;
    }
    baseLyr.name = 'Base_Photo';

    var quadPx;
    if (CFG.quad.coord_space === 'normalized') {
      quadPx = {
        tl: [CFG.quad.tl[0] * wPx, CFG.quad.tl[1] * hPx],
        tr: [CFG.quad.tr[0] * wPx, CFG.quad.tr[1] * hPx],
        br: [CFG.quad.br[0] * wPx, CFG.quad.br[1] * hPx],
        bl: [CFG.quad.bl[0] * wPx, CFG.quad.bl[1] * hPx]
      };
    } else {
      quadPx = CFG.quad;
    }
    var boxL = Math.min(quadPx.tl[0], quadPx.tr[0], quadPx.br[0], quadPx.bl[0]);
    var boxR = Math.max(quadPx.tl[0], quadPx.tr[0], quadPx.br[0], quadPx.bl[0]);
    var boxT = Math.min(quadPx.tl[1], quadPx.tr[1], quadPx.br[1], quadPx.bl[1]);
    var boxB = Math.max(quadPx.tl[1], quadPx.tr[1], quadPx.br[1], quadPx.bl[1]);

    var soLayer;
    if (CFG.labelImagePath) {
      var lblFile = new File(CFG.labelImagePath);
      if (!lblFile.exists) throw new Error('MISSING_LABEL_IMAGE: ' + CFG.labelImagePath);
      workDoc.activeLayer = workDoc.layers[0];
      var plcDesc = new ActionDescriptor();
      plcDesc.putPath(__c2t('null'), lblFile);
      plcDesc.putEnumerated(__c2t('FTcs'), __c2t('QCSt'), __c2t('Qcsa'));
      executeAction(__c2t('Plc '), plcDesc, DialogModes.NO);
      soLayer = workDoc.activeLayer;
      soLayer.name = CFG.smartObjectLayerName;
    } else {
      soLayer = __createPlaceholderSmartObject(workDoc, CFG.smartObjectLayerName, Math.round(boxR - boxL), Math.round(boxB - boxT));
    }
    if (workDoc.layers.length > 1 && soLayer !== workDoc.layers[0]) {
      soLayer.move(workDoc.layers[0], ElementPlacement.PLACEBEFORE);
    }
    __fitActiveLayerToBox(soLayer, boxL, boxT, boxR, boxB);

    var mesh16 = CFG.precomputedPixelMesh || __solveHomographyAndMesh(quadPx, CFG.curvature);
    var appliedWarpMode = CFG.warpCandidate;
    if (CFG.warpCandidate === 'am_custom_envelope_4x4') {
      __applyCustomEnvelope4x4AM(soLayer, mesh16);
    } else if (CFG.warpCandidate === 'am_cylinder_arch') {
      __applyCylinderPresetAM(soLayer, CFG.curvature.cylinder_bend_pct || 25);
    }

    if (CFG.shading.bevel && CFG.shading.bevel.enabled) {
      workDoc.activeLayer = soLayer;
      __applyBevelStyleAM(CFG.shading.bevel.size_px, CFG.shading.bevel.depth_pct);
    }

    // Build clipped highlight/shadow shading layers above SO_Label (top-down build from SO upward)
    workDoc.activeLayer = soLayer;
    var baseMul = baseLyr.duplicate(soLayer, ElementPlacement.PLACEBEFORE);
    baseMul.name = 'Base_Lighting_Multiply';
    workDoc.activeLayer = baseMul;
    try { baseMul.desaturate(); } catch (e) {}
    baseMul.blendMode = BlendMode.MULTIPLY;
    baseMul.opacity = CFG.shading.base_multiply_opacity_pct;
    __ps_clipToLayerBelow(baseMul);

    // Shadow falloff curves layer with feathered left-shadow band mask
    var boxW = Math.max(8, boxR - boxL);
    var boxH = Math.max(8, boxB - boxT);
    __ps_makeRoiSelectionPx(
      workDoc,
      [Math.max(0, boxL), Math.max(0, boxT), Math.min(wPx, boxL + boxW * 0.42), Math.min(hPx, boxB)],
      'rectangle',
      Math.max(8, Math.round(boxW * 0.14))
    );
    workDoc.activeLayer = baseMul;
    var shadowCurve = __ps_createCurvesAdjustmentLayer(workDoc, 'Shadow_Falloff', [[0,0],[128,88],[255,215]]);
    shadowCurve.blendMode = BlendMode.MULTIPLY;
    shadowCurve.opacity = CFG.shading.shadow_opacity_pct;
    __ps_clipToLayerBelow(shadowCurve);
    workDoc.selection.deselect();

    // Specular highlight curves layer with feathered strip mask across cylinder/packaging face
    __ps_makeRoiSelectionPx(
      workDoc,
      [Math.max(0, boxL + boxW * 0.28), Math.max(0, boxT), Math.min(wPx, boxL + boxW * 0.56), Math.min(hPx, boxB)],
      'rectangle',
      Math.max(6, Math.round(boxW * 0.10))
    );
    workDoc.activeLayer = shadowCurve;
    var hiCurve = __ps_createCurvesAdjustmentLayer(workDoc, 'Highlight_Specular', [[0,30],[128,178],[255,255]]);
    hiCurve.blendMode = BlendMode.SCREEN;
    hiCurve.opacity = CFG.shading.highlight_opacity_pct;
    __ps_clipToLayerBelow(hiCurve);
    workDoc.selection.deselect();

    var savedPsd = __ps_saveAsPsd(workDoc, CFG.outputPsdPath, CFG.baseImagePath);
    var savedPreview = __ps_exportPreview(workDoc, CFG.previewPath, /[.]png$/i.test(CFG.previewPath) ? 'PNG' : 'JPEG', 10, CFG.maxPreviewDimPx, CFG.baseImagePath);
    workDoc.close(SaveOptions.DONOTSAVECHANGES);
    workDoc = null;

    var reopenReadback = null;
    if (CFG.verifyReopen) {
      reopenDoc = app.open(new File(savedPsd));
      var rInfo = __ps_docInfo(reopenDoc);
      var rSo = __ps_selectLayerByName(reopenDoc, CFG.smartObjectLayerName);
      reopenReadback = {
        document: rInfo,
        layers: __ps_collectLayerSummary(reopenDoc, 0),
        smart_object_meta: __ps_inspectSmartObjectMeta(rSo)
      };
      reopenDoc.close(SaveOptions.DONOTSAVECHANGES);
      reopenDoc = null;
    }

    return __ps_jsonStringify({
      ok: true,
      command: 'mockup-quad',
      ps_version: psVersion,
      warp_candidate: appliedWarpMode,
      computed_quad_px: quadPx,
      computed_mesh_16: mesh16,
      output_psd_path: savedPsd,
      preview_path: savedPreview,
      reopen_verification: reopenReadback
    });
  } catch (err) {
    return __ps_jsonStringify({
      ok: false,
      command: 'mockup-quad',
      error: String(err && err.message ? err.message : err)
    });
  } finally {
    if (srcDoc) { try { srcDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {} }
    if (workDoc) { try { workDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {} }
    if (reopenDoc) { try { reopenDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {} }
    __ps_endEnv(env);
  }
})();
`;
}

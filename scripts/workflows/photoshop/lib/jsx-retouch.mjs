import path from 'node:path';
import {
  JSX_COMMON_HELPERS,
  jsxLiteral,
  toExtendScriptPath,
} from './jsx-common.mjs';

/**
 * Local Retouch fixed JSX template:
 * - Never rasterizes Original Smart Object in place (duplicates to Retouch_Work_Base)
 * - Explicitly distinguishes 16-bit vs 8-bit Frequency Separation (Add+Invert+Scale2+Offset0 vs Subtract+Scale2+Offset128)
 * - Executes real local ROI edits: offline Content-Aware Fill, explicit source_point clone patch,
 *   actual Dodge/Burn tonal writes onto preserved 50% gray D&B layer, masked small-region Curves,
 *   hair-edge halo curve / flyaway cleanup, FS Low smoothing, and FS High texture clone
 * - Exports Before & After full previews + 1:1 native 100% pixel crops (+ side-by-side compare PNG)
 * - Save-As distinct editable PSD + reopen verification
 * - NOTE: Creative/aesthetic retouching judgment is NOT validated by template verification.
 */
export function buildLocalRetouchJsx(cfg) {
  const stem = path.basename(cfg.output_psd_path, path.extname(cfg.output_psd_path));
  const beforePreviewPath = toExtendScriptPath(path.join(cfg.output_dir, `${stem}-before-preview.jpg`));
  const afterPreviewPath = toExtendScriptPath(path.join(cfg.output_dir, `${stem}-after-preview.jpg`));

  const payload = {
    sourcePath: toExtendScriptPath(cfg.source_path),
    outputPsdPath: toExtendScriptPath(cfg.output_psd_path),
    outputDir: toExtendScriptPath(cfg.output_dir),
    stem,
    beforePreviewPath,
    afterPreviewPath,
    expectedDocumentId: cfg.expected_document_id,
    expectedDocumentName: cfg.expected_document_name,
    preserveOriginalSmartObject: Boolean(cfg.preserve_original_smart_object),
    frequencySeparation: cfg.frequency_separation,
    dodgeBurn: cfg.dodge_burn,
    export100PctCrops: Boolean(cfg.export_100pct_crops),
    maxPreviewDimPx: cfg.max_preview_dimension_px,
    verifyReopen: Boolean(cfg.verify_reopen),
    rois: cfg.rois,
  };

  return `// Fixed template: photoshop-capability/local-retouch
(function () {
${JSX_COMMON_HELPERS}
  var CFG = ${jsxLiteral(payload)};

  function __clamp(val, lo, hi) {
    return val < lo ? lo : (val > hi ? hi : val);
  }

  function __roiToPixelBoxes(roi, wPx, hPx) {
    var x1 = __clamp(Math.round(roi.bounds.x1 * wPx), 0, wPx - 2);
    var y1 = __clamp(Math.round(roi.bounds.y1 * hPx), 0, hPx - 2);
    var x2 = __clamp(Math.round(roi.bounds.x2 * wPx), x1 + 2, wPx);
    var y2 = __clamp(Math.round(roi.bounds.y2 * hPx), y1 + 2, hPx);

    var padPx = Math.round((roi.crop_padding_norm || 0.04) * Math.max(wPx, hPx));
    var cx1 = __clamp(x1 - padPx, 0, wPx - 4);
    var cy1 = __clamp(y1 - padPx, 0, hPx - 4);
    var cx2 = __clamp(x2 + padPx, cx1 + 4, wPx);
    var cy2 = __clamp(y2 + padPx, cy1 + 4, hPx);

    // Guarantee at least 128px square 100% crop context when document allows
    var minCrop = Math.min(128, Math.min(wPx, hPx));
    if (cx2 - cx1 < minCrop) {
      var needX = minCrop - (cx2 - cx1);
      cx1 = Math.max(0, cx1 - Math.floor(needX / 2));
      cx2 = Math.min(wPx, cx1 + minCrop);
      cx1 = Math.max(0, cx2 - minCrop);
    }
    if (cy2 - cy1 < minCrop) {
      var needY = minCrop - (cy2 - cy1);
      cy1 = Math.max(0, cy1 - Math.floor(needY / 2));
      cy2 = Math.min(hPx, cy1 + minCrop);
      cy1 = Math.max(0, cy2 - minCrop);
    }
    return {
      roiBoxPx: [x1, y1, x2, y2],
      cropBoxPx: [cx1, cy1, cx2, cy2]
    };
  }

  function __export100PctCropPng(doc, cropBoxPx, outPath) {
    __ps_assertDistinctPath(CFG.sourcePath, outPath, 'Crop export cannot overwrite source');
    var outFile = __ps_ensureParentDir(outPath);
    var dup = doc.duplicate('__crop_100pct_' + (new Date().getTime()), true);
    try {
      try { dup.flatten(); } catch (e) {}
      dup.crop([
        UnitValue(cropBoxPx[0], 'px'),
        UnitValue(cropBoxPx[1], 'px'),
        UnitValue(cropBoxPx[2], 'px'),
        UnitValue(cropBoxPx[3], 'px')
      ]);
      if (dup.bitsPerChannel !== BitsPerChannelType.EIGHT) {
        dup.bitsPerChannel = BitsPerChannelType.EIGHT;
      }
      var pngOpt = new PNGSaveOptions();
      pngOpt.compression = 6;
      pngOpt.interlaced = false;
      dup.saveAs(outFile, pngOpt, true, Extension.LOWERCASE);
      return {
        path: String(outFile.fsName),
        width_px: Math.round(dup.width.as('px')),
        height_px: Math.round(dup.height.as('px'))
      };
    } finally {
      dup.close(SaveOptions.DONOTSAVECHANGES);
    }
  }

  function __buildSideBySideComparePng(beforePngPath, afterPngPath, outComparePath) {
    var bFile = new File(beforePngPath);
    var aFile = new File(afterPngPath);
    if (!bFile.exists || !aFile.exists) return null;
    var outFile = __ps_ensureParentDir(outComparePath);
    var bDoc = app.open(bFile);
    var aDoc = app.open(aFile);
    try {
      var cw = Math.round(aDoc.width.as('px'));
      var ch = Math.round(aDoc.height.as('px'));
      var divider = 8;
      app.activeDocument = bDoc;
      bDoc.selection.selectAll();
      bDoc.selection.copy(false);
      app.activeDocument = aDoc;
      aDoc.resizeCanvas(UnitValue(cw * 2 + divider, 'px'), UnitValue(ch, 'px'), AnchorPosition.MIDDLERIGHT);
      var pasted = aDoc.paste();
      var pb = pasted.bounds;
      var curLeft = pb[0].as('px');
      var curTop = pb[1].as('px');
      pasted.translate(-curLeft, -curTop);
      aDoc.flatten();
      var pngOpt = new PNGSaveOptions();
      pngOpt.compression = 6;
      pngOpt.interlaced = false;
      aDoc.saveAs(outFile, pngOpt, true, Extension.LOWERCASE);
      return {
        path: String(outFile.fsName),
        width_px: cw * 2 + divider,
        height_px: ch,
        layout: 'left=before_100pct | right=after_100pct'
      };
    } finally {
      try { bDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {}
      try { aDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {}
    }
  }

  function __offlineContentAwareFill() {
    var fillDesc = new ActionDescriptor();
    fillDesc.putEnumerated(__s2t('using'), __s2t('fillContents'), __s2t('contentAware'));
    fillDesc.putUnitDouble(__s2t('opacity'), __s2t('percentUnit'), 100);
    fillDesc.putEnumerated(__s2t('mode'), __s2t('blendMode'), __s2t('normal'));
    executeAction(__s2t('fill'), fillDesc, DialogModes.NO);
  }

  function __contentAwarePatch(doc, sample, entry, width, height) {
    var roi = entry.roi;
    var box = entry.roi_box_px;
    var patch = sample.duplicate();
    patch.name = 'Cleanup - ' + roi.id;
    doc.activeLayer = patch;
    __ps_makeRoiSelectionPx(doc, box, roi.shape, roi.feather_px);
    __offlineContentAwareFill();
    doc.selection.deselect();

    // Retain the changed pixels and the feathered edge. Clear the rest
    // of the raster copy without using the Windows clipboard.
    var pad = Math.max(1, Math.ceil((roi.feather_px || 0) * 4));
    var keep = [Math.max(0, box[0] - pad), Math.max(0, box[1] - pad),
                Math.min(width, box[2] + pad), Math.min(height, box[3] + pad)];
    if (keep[0] > 0 || keep[1] > 0 || keep[2] < width || keep[3] < height) {
      __ps_makeRoiSelectionPx(doc, keep, 'rect', 0);
      doc.selection.invert();
      doc.selection.clear();
      doc.selection.deselect();
    }
    return patch.name;
  }

  function __sourcePointClonePatch(doc, targetLayer, roi, roiBoxPx, wPx, hPx) {
    var tw = roiBoxPx[2] - roiBoxPx[0];
    var th = roiBoxPx[3] - roiBoxPx[1];
    var srcCx = Math.round(roi.source_point.x * wPx);
    var srcCy = Math.round(roi.source_point.y * hPx);
    var sx1 = __clamp(srcCx - Math.floor(tw / 2), 0, wPx - 2);
    var sy1 = __clamp(srcCy - Math.floor(th / 2), 0, hPx - 2);
    var sx2 = __clamp(sx1 + tw, sx1 + 2, wPx);
    var sy2 = __clamp(sy1 + th, sy1 + 2, hPx);

    doc.activeLayer = targetLayer;
    __ps_makeRoiSelectionPx(doc, [sx1, sy1, sx2, sy2], roi.shape, roi.feather_px);
    doc.selection.copy(false);
    doc.selection.deselect();

    var patch = doc.paste();
    patch.name = '__tmp_patch_' + roi.id;
    var pb = patch.bounds;
    var patchCx = (pb[0].as('px') + pb[2].as('px')) / 2;
    var patchCy = (pb[1].as('px') + pb[3].as('px')) / 2;
    var tgtCx = (roiBoxPx[0] + roiBoxPx[2]) / 2;
    var tgtCy = (roiBoxPx[1] + roiBoxPx[3]) / 2;
    patch.translate(tgtCx - patchCx, tgtCy - patchCy);
    if (roi.strength && roi.strength < 100) {
      patch.opacity = Math.max(15, Math.min(100, roi.strength));
    }
    patch.merge();
  }

  function __applyFrequencySeparation(doc, workBaseLayer, radiusPx) {
    var bits = doc.bitsPerChannel;
    if (bits === BitsPerChannelType.THIRTYTWO) {
      throw new Error('UNSUPPORTED_BIT_DEPTH_32: 32-bit Apply Image FS is disabled; convert to 16-bit or 8-bit first');
    }
    var is16Bit = (bits === BitsPerChannelType.SIXTEEN);
    var fsGroup = doc.layerSets.add();
    fsGroup.name = 'Frequency Separation';
    if (workBaseLayer.parent === doc) {
      fsGroup.move(workBaseLayer, ElementPlacement.PLACEBEFORE);
    }

    var lowLayer = workBaseLayer.duplicate(fsGroup, ElementPlacement.INSIDE);
    lowLayer.name = 'FS Low';
    if (lowLayer.kind === LayerKind.SMARTOBJECT) {
      doc.activeLayer = lowLayer;
      lowLayer.rasterize(RasterizeType.ENTIRELAYER);
    }

    var highLayer = lowLayer.duplicate(lowLayer, ElementPlacement.PLACEBEFORE);
    highLayer.name = 'FS High';

    doc.activeLayer = lowLayer;
    lowLayer.applyGaussianBlur(radiusPx);

    doc.activeLayer = highLayer;
    var desc = new ActionDescriptor();
    var calcDesc = new ActionDescriptor();
    var srcRef = new ActionReference();
    srcRef.putEnumerated(__s2t('channel'), __s2t('channel'), __s2t('RGB'));
    srcRef.putName(__s2t('layer'), 'FS Low');
    calcDesc.putReference(__s2t('to'), srcRef);
    if (is16Bit) {
      // Canonical 16-bit lossless formula: Add + Invert(Low) + Scale 2 + Offset 0
      calcDesc.putBoolean(__s2t('invert'), true);
      calcDesc.putEnumerated(__s2t('calculation'), __s2t('calculationType'), __s2t('add'));
      calcDesc.putDouble(__s2t('scale'), 2);
      calcDesc.putInteger(__s2t('offset'), 0);
    } else {
      // Canonical 8-bit formula: Subtract + Scale 2 + Offset 128
      calcDesc.putEnumerated(__s2t('calculation'), __s2t('calculationType'), __s2t('subtract'));
      calcDesc.putDouble(__s2t('scale'), 2);
      calcDesc.putInteger(__s2t('offset'), 128);
    }
    calcDesc.putBoolean(__s2t('preserveTransparency'), false);
    desc.putObject(__s2t('with'), __s2t('calculation'), calcDesc);
    executeAction(__s2t('applyImageEvent'), desc, DialogModes.NO);
    highLayer.blendMode = BlendMode.LINEARLIGHT;

    return {
      group: fsGroup,
      low: lowLayer,
      high: highLayer,
      formula_applied: is16Bit ? '16bit_add_invert_scale2_offset0' : '8bit_subtract_scale2_offset128'
    };
  }

  function __createDodgeBurnLayer(doc, blendModeStr) {
    var dbLayer = doc.artLayers.add();
    dbLayer.name = 'Dodge & Burn';
    doc.activeLayer = dbLayer;
    doc.selection.selectAll();
    var gray = new SolidColor();
    gray.rgb.red = 128; gray.rgb.green = 128; gray.rgb.blue = 128;
    doc.selection.fill(gray, ColorBlendMode.NORMAL, 100, false);
    doc.selection.deselect();
    dbLayer.blendMode = (blendModeStr === 'overlay') ? BlendMode.OVERLAY : BlendMode.SOFTLIGHT;
    return dbLayer;
  }

  var env = __ps_beginEnv();
  var srcOpened = null;
  var workDoc = null;
  var reopenDoc = null;
  try {
    var psVersion = __ps_assertPs268();
    __ps_assertDistinctPath(CFG.sourcePath, CFG.outputPsdPath, 'Output PSD must differ from source');
    srcOpened = __ps_openOrMatchDocument({
      targetPath: CFG.sourcePath,
      expectedDocumentId: CFG.expectedDocumentId,
      expectedDocumentName: CFG.expectedDocumentName
    });
    var srcDoc = srcOpened.doc;
    var beforeDocInfo = __ps_docInfo(srcDoc);
    var wPx = beforeDocInfo.width_px;
    var hPx = beforeDocInfo.height_px;

    if (srcDoc.bitsPerChannel === BitsPerChannelType.THIRTYTWO && CFG.frequencySeparation.enabled) {
      throw new Error('UNSUPPORTED_BIT_DEPTH_32: cannot execute 8/16-bit Frequency Separation on 32-bit doc');
    }

    workDoc = srcDoc.duplicate('__retouch_work_tmp', false);
    if (srcOpened.openedFresh) {
      srcDoc.close(SaveOptions.DONOTSAVECHANGES);
    }
    srcOpened = null;
    app.activeDocument = workDoc;
    if (workDoc.mode !== DocumentMode.RGB) {
      workDoc.changeMode(ChangeMode.RGB);
    }

    // 1) Before preview & exact 100% ROI crops BEFORE any edits
    var beforePreviewSaved = __ps_exportPreview(workDoc, CFG.beforePreviewPath, 'JPEG', 10, CFG.maxPreviewDimPx, CFG.sourcePath);
    var roiRecords = [];
    for (var i = 0; i < CFG.rois.length; i++) {
      var roi = CFG.rois[i];
      var boxes = __roiToPixelBoxes(roi, wPx, hPx);
      var beforeCropInfo = null;
      if (CFG.export100PctCrops) {
        var beforeCropPath = CFG.outputDir + '/' + CFG.stem + '-crop-' + roi.id + '-before.png';
        beforeCropInfo = __export100PctCropPng(workDoc, boxes.cropBoxPx, beforeCropPath);
      }
      roiRecords.push({
        roi: roi,
        roi_box_px: boxes.roiBoxPx,
        crop_box_px: boxes.cropBoxPx,
        before_crop: beforeCropInfo,
        after_crop: null,
        compare_crop: null,
        executed_op: null
      });
    }

    // 2) Preserve Original Smart Object intact at bottom + create Retouch_Work_Base above it
    var origSoLayer = null;
    var workBaseLayer = null;
    var existingSo = null;
    for (var li = workDoc.layers.length - 1; li >= 0; li--) {
      if (workDoc.layers[li].kind === LayerKind.SMARTOBJECT) {
        existingSo = workDoc.layers[li];
        break;
      }
    }
    if (existingSo) {
      origSoLayer = existingSo;
    } else {
      var bottomLyr = workDoc.layers[workDoc.layers.length - 1];
      if (bottomLyr.isBackgroundLayer) bottomLyr.isBackgroundLayer = false;
      workDoc.activeLayer = bottomLyr;
      if (CFG.preserveOriginalSmartObject) {
        executeAction(__s2t('newPlacedLayer'), new ActionDescriptor(), DialogModes.NO);
        origSoLayer = workDoc.activeLayer;
        origSoLayer.name = 'Original_SO';
      } else {
        origSoLayer = bottomLyr;
      }
    }

    workDoc.activeLayer = origSoLayer;
    if (workDoc.layers.length > 1) {
      workBaseLayer = workDoc.artLayers.add();
      workBaseLayer.name = 'Retouch_Work_Base';
      if (workBaseLayer !== workDoc.layers[0]) {
        workBaseLayer.move(workDoc.layers[0], ElementPlacement.PLACEBEFORE);
      }
      workDoc.activeLayer = workBaseLayer;
      var stampDesc = new ActionDescriptor();
      stampDesc.putBoolean(__s2t('duplicate'), true);
      executeAction(__s2t('mergeVisible'), stampDesc, DialogModes.NO);
      workBaseLayer = workDoc.activeLayer;
      workBaseLayer.name = 'Retouch_Work_Base';
    } else {
      workBaseLayer = origSoLayer.duplicate(origSoLayer, ElementPlacement.PLACEBEFORE);
      workBaseLayer.name = 'Retouch_Work_Base';
      if (workBaseLayer.kind === LayerKind.SMARTOBJECT) {
        workDoc.activeLayer = workBaseLayer;
        workBaseLayer.rasterize(RasterizeType.ENTIRELAYER);
      }
    }

    // 3) Macro distraction cleanup & explicit source_point clones on Retouch_Work_Base (pre-FS so FS High captures clean base)
    for (var ri = 0; ri < roiRecords.length; ri++) {
      var entry = roiRecords[ri];
      var r = entry.roi;
      if (r.mode === 'remove_distraction') {
        if (CFG.frequencySeparation.enabled) {
          workDoc.activeLayer = workBaseLayer;
          __ps_makeRoiSelectionPx(workDoc, entry.roi_box_px, r.shape, r.feather_px);
          __offlineContentAwareFill();
          workDoc.selection.deselect();
          entry.executed_op = { layer: 'Retouch_Work_Base', action: 'contentAware_offline' };
        } else {
          var patchName = __contentAwarePatch(workDoc, workBaseLayer, entry, wPx, hPx);
          entry.executed_op = { layer: patchName, action: 'contentAware_offline', separate_layer: true };
        }
      } else if (r.mode === 'clone_patch') {
        __sourcePointClonePatch(workDoc, workBaseLayer, r, entry.roi_box_px, wPx, hPx);
        entry.executed_op = { layer: 'Retouch_Work_Base', action: 'source_point_clone_patch', source_point: r.source_point };
      }
    }

    // 4) Frequency Separation stack (8-bit vs 16-bit exact formula) + FS Low/High ROI edits
    var fsInfo = null;
    if (CFG.frequencySeparation.enabled) {
      fsInfo = __applyFrequencySeparation(workDoc, workBaseLayer, CFG.frequencySeparation.radius_px);
      for (var fi = 0; fi < roiRecords.length; fi++) {
        var fEntry = roiRecords[fi];
        var fr = fEntry.roi;
        if (fr.mode === 'fs_smooth') {
          workDoc.activeLayer = fsInfo.low;
          __ps_makeRoiSelectionPx(workDoc, fEntry.roi_box_px, fr.shape, fr.feather_px);
          fsInfo.low.applyGaussianBlur(fr.blur_radius_px || 4);
          workDoc.selection.deselect();
          fEntry.executed_op = { layer: 'FS Low', action: 'local_gaussian_smooth', radius_px: fr.blur_radius_px || 4 };
        } else if (fr.mode === 'fs_texture_clone') {
          __sourcePointClonePatch(workDoc, fsInfo.high, fr, fEntry.roi_box_px, wPx, hPx);
          fEntry.executed_op = { layer: 'FS High', action: 'fs_high_source_texture_clone', source_point: fr.source_point };
        }
      }
    }

    // 5) Real written local Dodge & Burn on preserved 50% gray layer (not empty!)
    var dbLayer = null;
    var dbWrites = 0;
    if (CFG.dodgeBurn.enabled) {
      dbLayer = __createDodgeBurnLayer(workDoc, CFG.dodgeBurn.blend_mode);
      for (var di = 0; di < roiRecords.length; di++) {
        var dEntry = roiRecords[di];
        var dr = dEntry.roi;
        if (dr.mode === 'dodge' || dr.mode === 'burn') {
          workDoc.activeLayer = dbLayer;
          var delta = Math.round((dr.strength / 100) * 110);
          var v = (dr.mode === 'dodge') ? Math.min(255, 128 + delta) : Math.max(0, 128 - delta);
          if (dr.stroke_points && dr.stroke_points.length >= 2) {
            __ps_makeRoiSelectionPx(workDoc, dEntry.roi_box_px, dr.shape, dr.feather_px);
            __ps_strokeNormalizedBrush(
              workDoc,
              dbLayer,
              dr.stroke_points,
              wPx,
              hPx,
              dr.brush_diameter_px || 28,
              dr.brush_hardness_pct || 0,
              [v, v, v]
            );
            workDoc.selection.deselect();
            dbWrites++;
            dEntry.executed_op = {
              layer: 'Dodge & Burn',
              action: dr.mode === 'dodge' ? 'local_dodge_brush_stroke' : 'local_burn_brush_stroke',
              rgb_level: v,
              stroke_point_count: dr.stroke_points.length,
              brush_diameter_px: dr.brush_diameter_px || 28
            };
          } else {
            __ps_makeRoiSelectionPx(workDoc, dEntry.roi_box_px, dr.shape, dr.feather_px);
            var tone = new SolidColor();
            tone.rgb.red = v; tone.rgb.green = v; tone.rgb.blue = v;
            var fillOpacity = Math.min(100, Math.max(6, Math.round(dr.strength * 0.65)));
            workDoc.selection.fill(tone, ColorBlendMode.NORMAL, fillOpacity, false);
            workDoc.selection.deselect();
            dbWrites++;
            dEntry.executed_op = {
              layer: 'Dodge & Burn',
              action: dr.mode === 'dodge' ? 'local_dodge_fill' : 'local_burn_fill',
              rgb_level: v,
              fill_opacity_pct: fillOpacity
            };
          }
        }
      }
    }

    // 6) Small-region masked Curves & Hair-Edge cleanup layers
    var createdMaskCurveNames = [];
    for (var ci = 0; ci < roiRecords.length; ci++) {
      var cEntry = roiRecords[ci];
      var cr = cEntry.roi;
      if (cr.mode === 'curves') {
        workDoc.activeLayer = workDoc.layers[0];
        __ps_makeRoiSelectionPx(workDoc, cEntry.roi_box_px, cr.shape, cr.feather_px);
        var cname = 'Local_Curve_' + cr.id;
        __ps_createCurvesAdjustmentLayer(workDoc, cname, cr.curve_points);
        workDoc.selection.deselect();
        createdMaskCurveNames.push(cname);
        cEntry.executed_op = { layer: cname, action: 'masked_local_curves', points: cr.curve_points };
      } else if (cr.mode === 'hair_edge') {
        var hairDetails = [];
        if (cr.source_point) {
          __sourcePointClonePatch(workDoc, workBaseLayer, cr, cEntry.roi_box_px, wPx, hPx);
          hairDetails.push('flyaway_source_clone');
        }
        workDoc.activeLayer = workDoc.layers[0];
        __ps_makeRoiSelectionPx(workDoc, cEntry.roi_box_px, cr.shape, Math.max(2, cr.feather_px));
        var hname = 'Local_HairEdge_' + cr.id;
        var hairPts = cr.curve_points || [[0,0],[150,136],[255,232]];
        var hairCurve = __ps_createCurvesAdjustmentLayer(workDoc, hname, hairPts);
        hairCurve.opacity = Math.min(100, Math.max(15, Math.round(cr.strength * 1.5)));
        workDoc.selection.deselect();
        createdMaskCurveNames.push(hname);
        hairDetails.push('masked_halo_curve');
        cEntry.executed_op = { layer: hname, action: hairDetails.join('+') };
      }
    }

    // 7) After preview & 1:1 100% crops + side-by-side PNG comparisons
    var afterPreviewSaved = __ps_exportPreview(workDoc, CFG.afterPreviewPath, 'JPEG', 10, CFG.maxPreviewDimPx, CFG.sourcePath);
    for (var ai = 0; ai < roiRecords.length; ai++) {
      var aEntry = roiRecords[ai];
      if (CFG.export100PctCrops) {
        var afterCropPath = CFG.outputDir + '/' + CFG.stem + '-crop-' + aEntry.roi.id + '-after.png';
        aEntry.after_crop = __export100PctCropPng(workDoc, aEntry.crop_box_px, afterCropPath);
        if (aEntry.before_crop && aEntry.after_crop) {
          var comparePath = CFG.outputDir + '/' + CFG.stem + '-crop-' + aEntry.roi.id + '-compare.png';
          aEntry.compare_crop = __buildSideBySideComparePng(aEntry.before_crop.path, aEntry.after_crop.path, comparePath);
        }
      }
    }

    // 8) Save-As distinct editable PSD + close + reopen verification
    var originalLayerName = origSoLayer.name;
    var savedPsdPath = __ps_saveAsPsd(workDoc, CFG.outputPsdPath, CFG.sourcePath);
    workDoc.close(SaveOptions.DONOTSAVECHANGES);
    workDoc = null;

    var reopenChecks = null;
    if (CFG.verifyReopen) {
      reopenDoc = app.open(new File(savedPsdPath));
      var rDocInfo = __ps_docInfo(reopenDoc);
      var rLayers = __ps_collectLayerSummary(reopenDoc, 0);
      var hasOrigSo = Boolean(__ps_findLayerRecursive(reopenDoc, originalLayerName));
      var rOrigMeta = hasOrigSo ? __ps_inspectSmartObjectMeta(__ps_findLayerRecursive(reopenDoc, originalLayerName)) : null;
      var hasDb = dbLayer ? Boolean(__ps_findLayerRecursive(reopenDoc, 'Dodge & Burn')) : null;
      var fsLowFound = fsInfo ? Boolean(__ps_findLayerRecursive(reopenDoc, 'FS Low')) : null;
      var fsHighFound = fsInfo ? Boolean(__ps_findLayerRecursive(reopenDoc, 'FS High')) : null;
      var maskedCurvesOk = true;
      for (var mci = 0; mci < createdMaskCurveNames.length; mci++) {
        var mc = __ps_findLayerRecursive(reopenDoc, createdMaskCurveNames[mci]);
        if (!mc || !__ps_hasUserMask(mc)) {
          maskedCurvesOk = false;
          break;
        }
      }
      var cleanupPatches = [];
      for (var pi = 0; pi < roiRecords.length; pi++) {
        var op = roiRecords[pi].executed_op;
        if (!op || !op.separate_layer) continue;
        var savedPatch = reopenDoc.artLayers.getByName(op.layer);
        if (savedPatch.kind !== LayerKind.NORMAL) throw new Error('Cleanup raster was not preserved: ' + op.layer);
        cleanupPatches.push(savedPatch.name);
      }
      reopenChecks = {
        cleanup_patches: cleanupPatches,
        document: rDocInfo,
        original_layer_preserved: hasOrigSo,
        original_layer_kind: rOrigMeta ? rOrigMeta.kind : null,
        dodge_burn_layer_preserved: hasDb,
        dodge_burn_strokes_written: dbWrites,
        fs_low_preserved: fsLowFound,
        fs_high_preserved: fsHighFound,
        masked_curves_with_user_mask: maskedCurvesOk,
        bits_per_channel_preserved: rDocInfo.bits_per_channel === beforeDocInfo.bits_per_channel,
        layer_count: rLayers.length
      };
      reopenDoc.close(SaveOptions.DONOTSAVECHANGES);
      reopenDoc = null;
    }

    var outRois = [];
    for (var riOut = 0; riOut < roiRecords.length; riOut++) {
      var rItem = roiRecords[riOut];
      outRois.push({
        id: rItem.roi.id,
        mode: rItem.roi.mode,
        roi_box_px: rItem.roi_box_px,
        crop_box_px: rItem.crop_box_px,
        executed_op: rItem.executed_op,
        before_crop: rItem.before_crop,
        after_crop: rItem.after_crop,
        compare_crop: rItem.compare_crop
      });
    }

    return __ps_jsonStringify({
      ok: true,
      command: 'local-retouch',
      ps_version: psVersion,
      creative_judgment_validated: false,
      note: 'Deterministic template execution & non-destructive layer/mask structure only; aesthetic/creative retouch judgment is NOT validated.',
      source_document: beforeDocInfo,
      output_psd_path: savedPsdPath,
      before_preview_path: beforePreviewSaved,
      after_preview_path: afterPreviewSaved,
      frequency_separation: fsInfo ? {
        enabled: true,
        formula: fsInfo.formula_applied,
        radius_px: CFG.frequencySeparation.radius_px
      } : { enabled: false },
      dodge_burn: dbLayer ? {
        enabled: true,
        blend_mode: CFG.dodgeBurn.blend_mode,
        strokes_written: dbWrites
      } : { enabled: false },
      roi_results: outRois,
      reopen_verification: reopenChecks
    });
  } catch (err) {
    return __ps_jsonStringify({
      ok: false,
      command: 'local-retouch',
      creative_judgment_validated: false,
      error: String(err && err.message ? err.message : err) + ' (JSX line ' + (err.line || '?') + ')'
    });
  } finally {
    if (srcOpened && srcOpened.openedFresh && srcOpened.doc) {
      try { srcOpened.doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {}
    }
    if (workDoc) { try { workDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {} }
    if (reopenDoc) { try { reopenDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (e) {} }
    __ps_endEnv(env);
  }
})();
`;
}

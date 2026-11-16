import { JSX_COMMON_HELPERS } from './jsx-helpers.mjs';

function es3Literal(value) {
  return JSON.stringify(value);
}

/**
 * Guarded capability probe script for Photoshop 26.8 Windows.
 * Never alters user files on disk and never invokes cloud Select Subject (commandID 1471).
 */
export function buildProbeHairCapabilityJsx(cfg) {
  const cfgJson = es3Literal({
    sourcePath: cfg.source_path || null,
    probeDeviceKey: Boolean(cfg.probe_device_key),
    probeSelectAndMask: Boolean(cfg.probe_select_and_mask),
    probeApplyImage: Boolean(cfg.probe_apply_image),
    strictLocalDevice: Boolean(cfg.strict_local_device),
  });

  return `(function () {
${JSX_COMMON_HELPERS}
  var CFG = ${cfgJson};
  var env = __ps_beginEnv();
  var openedSrc = null;
  var workDoc = null;
  var srcDocForApply = null;
  try {
    var psVersion = __ps_assertPs268();
    if (CFG.sourcePath) {
      var srcFile = new File(CFG.sourcePath);
      if (!srcFile.exists) {
        throw new Error('Probe source_path does not exist: ' + CFG.sourcePath);
      }
      openedSrc = __ps_openWorkingDocument(srcFile);
      workDoc = openedSrc.duplicate('__ps_hair_probe_doc', false);
      openedSrc.close(SaveOptions.DONOTSAVECHANGES);
      openedSrc = null;
    } else {
      workDoc = app.documents.add(
        UnitValue(160, 'px'),
        UnitValue(160, 'px'),
        72,
        '__ps_hair_probe_doc',
        NewDocumentMode.RGB,
        DocumentFill.TRANSPARENT
      );
      var bgCol = new SolidColor();
      bgCol.rgb.red = 235; bgCol.rgb.green = 235; bgCol.rgb.blue = 235;
      workDoc.selection.selectAll();
      workDoc.selection.fill(bgCol);
      var fgCol = new SolidColor();
      fgCol.rgb.red = 25; fgCol.rgb.green = 30; fgCol.rgb.blue = 36;
      workDoc.selection.select([[40, 24], [120, 24], [120, 144], [40, 144]]);
      workDoc.selection.fill(fgCol);
      __ps_deselect(workDoc);
    }

    app.activeDocument = workDoc;
    var layer = workDoc.activeLayer;
    if (layer && layer.isBackgroundLayer) {
      layer.isBackgroundLayer = false;
    }

    var probeAutoDeviceKey = { probed: false, supported: false, hadSelection: false, error: null };
    if (CFG.probeDeviceKey) {
      probeAutoDeviceKey.probed = true;
      try {
        __ps_deselect(workDoc);
        var d1 = new ActionDescriptor();
        d1.putBoolean(__ps_s2t('sampleAllLayers'), false);
        d1.putBoolean(__ps_s2t('device'), true);
        executeAction(__ps_s2t('autoCutout'), d1, DialogModes.NO);
        probeAutoDeviceKey.supported = true;
        probeAutoDeviceKey.hadSelection = __ps_hasSelection(workDoc);
      } catch (eDev) {
        probeAutoDeviceKey.error = String(eDev);
      }
    }

    var probeAutoLocal = { probed: true, supported: false, hadSelection: false, error: null };
    try {
      __ps_deselect(workDoc);
      var d2 = new ActionDescriptor();
      d2.putBoolean(__ps_s2t('sampleAllLayers'), false);
      executeAction(__ps_s2t('autoCutout'), d2, DialogModes.NO);
      probeAutoLocal.supported = true;
      probeAutoLocal.hadSelection = __ps_hasSelection(workDoc);
    } catch (eLoc) {
      probeAutoLocal.error = String(eLoc);
    }

    if (!__ps_hasSelection(workDoc)) {
      workDoc.selection.select([[40, 24], [120, 24], [120, 144], [40, 144]]);
    }

    var probeSmartBrush = { probed: false, supported: false, hadSelection: false, error: null };
    var probeRefineLegacy = { probed: false, supported: false, hadSelection: false, error: null };
    if (CFG.probeSelectAndMask) {
      probeSmartBrush.probed = true;
      try {
        var sb = new ActionDescriptor();
        sb.putInteger(__ps_s2t('smartBrushRadius'), 4);
        sb.putBoolean(__ps_s2t('smartBrushUseSmartRadius'), true);
        sb.putInteger(__ps_s2t('smartBrushSmooth'), 1);
        sb.putUnitDouble(__ps_s2t('smartBrushFeather'), __ps_c2t('#Pxl'), 0.4);
        sb.putUnitDouble(__ps_s2t('smartBrushContrast'), __ps_c2t('#Prc'), 5);
        sb.putUnitDouble(__ps_s2t('smartBrushShiftEdge'), __ps_c2t('#Prc'), -2);
        sb.putBoolean(__ps_s2t('sampleAllLayers'), false);
        sb.putBoolean(__ps_s2t('smartBrushDecontaminate'), false);
        sb.putEnumerated(
          __ps_s2t('refineEdgeOutput'),
          __ps_s2t('refineEdgeOutput'),
          __ps_s2t('selectionOutputToSelection')
        );
        executeAction(__ps_s2t('smartBrushWorkspace'), sb, DialogModes.NO);
        probeSmartBrush.supported = true;
        probeSmartBrush.hadSelection = __ps_hasSelection(workDoc);
      } catch (eSb) {
        probeSmartBrush.error = String(eSb);
      }

      if (!__ps_hasSelection(workDoc)) {
        workDoc.selection.select([[40, 24], [120, 24], [120, 144], [40, 144]]);
      }

      probeRefineLegacy.probed = true;
      try {
        var rf = new ActionDescriptor();
        rf.putUnitDouble(__ps_s2t('BorderRadius'), __ps_s2t('pixelsUnit'), 4);
        rf.putBoolean(__ps_s2t('AutoRadius'), true);
        rf.putInteger(__ps_s2t('Smooth'), 1);
        rf.putUnitDouble(__ps_s2t('FeatherRadius'), __ps_s2t('pixelsUnit'), 0.4);
        rf.putUnitDouble(__ps_s2t('BorderContrast'), __ps_s2t('percentUnit'), 5);
        rf.putUnitDouble(__ps_s2t('Choke'), __ps_s2t('percentUnit'), -2);
        rf.putBoolean(__ps_s2t('Decontaminate'), false);
        rf.putEnumerated(__ps_s2t('Output'), __ps_s2t('Output'), __ps_s2t('selectionOutputToSelection'));
        executeAction(__ps_s2t('refineSelectionEdge'), rf, DialogModes.NO);
        probeRefineLegacy.supported = true;
        probeRefineLegacy.hadSelection = __ps_hasSelection(workDoc);
      } catch (eRf) {
        probeRefineLegacy.error = String(eRf);
      }
    }

    var probeApplyImage = { probed: false, supported: false, hasUserMask: false, error: null };
    if (CFG.probeApplyImage) {
      probeApplyImage.probed = true;
      try {
        __ps_deselect(workDoc);
        __ps_makeRevealAllLayerMask();
        srcDocForApply = app.documents.add(
          workDoc.width,
          workDoc.height,
          workDoc.resolution,
          '__ps_hair_probe_matte',
          NewDocumentMode.RGB,
          DocumentFill.BLACK
        );
        var wCol = new SolidColor();
        wCol.rgb.red = 255; wCol.rgb.green = 255; wCol.rgb.blue = 255;
        srcDocForApply.selection.select([[36, 20], [124, 20], [124, 148], [36, 148]]);
        srcDocForApply.selection.fill(wCol);
        __ps_deselect(srcDocForApply);
        srcDocForApply.flatten();

        app.activeDocument = workDoc;
        __ps_selectLayerMaskChannel();
        var appDesc = new ActionDescriptor();
        var calcDesc = new ActionDescriptor();
        var srcRef = new ActionReference();
        srcRef.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('RGB '));
        srcRef.putEnumerated(__ps_c2t('Lyr '), __ps_c2t('Ordn'), __ps_c2t('Mrgd'));
        srcRef.putName(__ps_c2t('Dcmn'), srcDocForApply.name);
        calcDesc.putReference(__ps_c2t('T   '), srcRef);
        appDesc.putObject(__ps_c2t('With'), __ps_c2t('Clcl'), calcDesc);
        executeAction(__ps_s2t('applyImageEvent'), appDesc, DialogModes.NO);
        __ps_restoreComponentChannels(workDoc);
        var mInfo = __ps_inspectActiveLayerMask();
        probeApplyImage.supported = true;
        probeApplyImage.hasUserMask = mInfo.hasUserMask;
      } catch (eApp) {
        probeApplyImage.error = String(eApp);
      }
    }

    var probeSolidAndAdj = { supported: false, error: null };
    try {
      app.activeDocument = workDoc;
      __ps_deselect(workDoc);
      __ps_makeSolidColorFillLayer('__probe_bg', '#141820');
      __ps_makeHueSatAdjustmentLayer('__probe_spill', 0, -40, -10, 70, false);
      probeSolidAndAdj.supported = true;
    } catch (eLyr) {
      probeSolidAndAdj.error = String(eLyr);
    }

    return __ps_jsonStringify({
      ok: true,
      action: 'probe',
      photoshopVersion: psVersion,
      strictLocalDevice: CFG.strictLocalDevice,
      cloudSelectSubjectInvoked: false,
      probes: {
        autoCutoutWithDeviceKey: probeAutoDeviceKey,
        autoCutoutLocalSampleAllLayersFalse: probeAutoLocal,
        smartBrushWorkspace: probeSmartBrush,
        refineSelectionEdge: probeRefineLegacy,
        applyImageEvent: probeApplyImage,
        solidColorAndHueSatLayers: probeSolidAndAdj
      }
    });
  } finally {
    if (srcDocForApply) { try { srcDocForApply.close(SaveOptions.DONOTSAVECHANGES); } catch (eS) {} }
    if (workDoc) { try { workDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (eW) {} }
    if (openedSrc) { try { openedSrc.close(SaveOptions.DONOTSAVECHANGES); } catch (eO) {} }
    __ps_endEnv(env);
  }
})();
`;
}

/**
 * Fixed-template hair isolation script (`isolate` and `import-matte`).
 * Leaves source_path and matte_path untouched and writes strictly via Save-As.
 */
export function buildHairIsolationJsx(cfg) {
  const cfgJson = es3Literal({
    action: cfg.action,
    mode: cfg.mode,
    sourcePath: cfg.source_path,
    outputPsdPath: cfg.output_psd_path,
    mattePath: cfg.fallback_matte_path,
    matteChannel: cfg.matte_channel,
    matteInvert: cfg.matte_invert,
    strictLocalDevice: cfg.strict_local_device,
    verifyReopen: cfg.verify_reopen,
    selectAndMask: cfg.select_and_mask,
    edgeSpill: cfg.edge_spill,
    comparison: cfg.comparison,
    exports: cfg.exports,
  });

  return `(function () {
${JSX_COMMON_HELPERS}
  var CFG = ${cfgJson};
  var NAMES = {
    origLayer: 'Original_SO',
    hairGroup: 'Hair_Isolation_Group',
    subjLayer: 'Subject_Isolated',
    spillLayer: 'Edge_Spill_Suppress',
    compGroup: 'Comparison_Backgrounds',
    darkLayer: 'BG_Compare_Dark',
    lightLayer: 'BG_Compare_Light'
  };

  function __runAutoCutoutLocal() {
    if (CFG.strictLocalDevice !== true) {
      throw new Error('strict_local_device must remain true.');
    }
    try {
      var dDev = new ActionDescriptor();
      dDev.putBoolean(__ps_s2t('sampleAllLayers'), false);
      dDev.putBoolean(__ps_s2t('device'), true);
      executeAction(__ps_s2t('autoCutout'), dDev, DialogModes.NO);
      return 'autoCutout_device_true';
    } catch (eDev) {
      var dLoc = new ActionDescriptor();
      dLoc.putBoolean(__ps_s2t('sampleAllLayers'), false);
      executeAction(__ps_s2t('autoCutout'), dLoc, DialogModes.NO);
      return 'autoCutout_sampleAllLayers_false';
    }
  }

  function __runSelectAndMaskRefine(doc, hairGroup, subjLayer, smCfg) {
    app.activeDocument = doc;
    doc.activeLayer = subjLayer;
    var tryDecontaminate = smCfg.decontaminate_colors ? true : false;

    function _execSmartBrush(decon, outEnum) {
      var sb = new ActionDescriptor();
      sb.putInteger(__ps_s2t('smartBrushRadius'), Math.round(smCfg.radius_px));
      sb.putBoolean(__ps_s2t('smartBrushUseSmartRadius'), smCfg.smart_radius ? true : false);
      sb.putInteger(__ps_s2t('smartBrushSmooth'), Math.round(smCfg.smooth));
      sb.putUnitDouble(__ps_s2t('smartBrushFeather'), __ps_c2t('#Pxl'), smCfg.feather_px);
      sb.putUnitDouble(__ps_s2t('smartBrushContrast'), __ps_c2t('#Prc'), smCfg.contrast_pct);
      sb.putUnitDouble(__ps_s2t('smartBrushShiftEdge'), __ps_c2t('#Prc'), smCfg.shift_edge_pct);
      sb.putBoolean(__ps_s2t('sampleAllLayers'), false);
      sb.putBoolean(__ps_s2t('smartBrushDecontaminate'), decon ? true : false);
      if (decon) {
        sb.putUnitDouble(
          __ps_s2t('smartBrushDeconAmount'),
          __ps_c2t('#Prc'),
          smCfg.decontaminate_amount_pct
        );
      }
      sb.putEnumerated(__ps_s2t('refineEdgeOutput'), __ps_s2t('refineEdgeOutput'), __ps_s2t(outEnum));
      executeAction(__ps_s2t('smartBrushWorkspace'), sb, DialogModes.NO);
    }

    function _execLegacyRefine(decon, outEnum) {
      var rf = new ActionDescriptor();
      rf.putUnitDouble(__ps_s2t('BorderRadius'), __ps_s2t('pixelsUnit'), smCfg.radius_px);
      rf.putBoolean(__ps_s2t('AutoRadius'), smCfg.smart_radius ? true : false);
      rf.putInteger(__ps_s2t('Smooth'), Math.round(smCfg.smooth));
      rf.putUnitDouble(__ps_s2t('FeatherRadius'), __ps_s2t('pixelsUnit'), smCfg.feather_px);
      rf.putUnitDouble(__ps_s2t('BorderContrast'), __ps_s2t('percentUnit'), smCfg.contrast_pct);
      rf.putUnitDouble(__ps_s2t('Choke'), __ps_s2t('percentUnit'), smCfg.shift_edge_pct);
      rf.putBoolean(__ps_s2t('Decontaminate'), decon ? true : false);
      if (decon) {
        rf.putUnitDouble(__ps_s2t('DeconWeight'), __ps_s2t('percentUnit'), smCfg.decontaminate_amount_pct);
      }
      rf.putEnumerated(__ps_s2t('Output'), __ps_s2t('Output'), __ps_s2t(outEnum));
      executeAction(__ps_s2t('refineSelectionEdge'), rf, DialogModes.NO);
    }

    function _adoptNewSheetIfEmitted(prevSubj, label) {
      var active = doc.activeLayer;
      if (active && active !== prevSubj) {
        active.name = NAMES.subjLayer;
        active.visible = true;
        if (active.parent !== hairGroup) {
          active.move(hairGroup, ElementPlacement.INSIDE);
        }
        try { prevSubj.remove(); } catch (eRm) {}
        return { layer: active, method: label, decontaminated: true };
      }
      var maskInfo = __ps_inspectActiveLayerMask();
      if (!maskInfo.hasUserMask && __ps_hasSelection(doc)) {
        __ps_makeLayerMaskFromSelection();
      }
      return { layer: prevSubj, method: label, decontaminated: false };
    }

    if (tryDecontaminate) {
      try {
        _execSmartBrush(true, 'selectionOutputToNewSheetAndMask');
        return _adoptNewSheetIfEmitted(subjLayer, 'smartBrushWorkspace_decontaminate');
      } catch (eSbDec) {
        try {
          _execLegacyRefine(true, 'selectionOutputToNewSheetAndMask');
          return _adoptNewSheetIfEmitted(subjLayer, 'refineSelectionEdge_decontaminate');
        } catch (eRfDec) {}
      }
    }

    try {
      _execSmartBrush(false, 'selectionOutputToSelection');
      if (__ps_hasSelection(doc)) {
        __ps_makeLayerMaskFromSelection();
        return { layer: subjLayer, method: 'smartBrushWorkspace_selection_mask', decontaminated: false };
      }
    } catch (eSbSel) {}

    try {
      _execLegacyRefine(false, 'selectionOutputToSelection');
      if (__ps_hasSelection(doc)) {
        __ps_makeLayerMaskFromSelection();
        return { layer: subjLayer, method: 'refineSelectionEdge_selection_mask', decontaminated: false };
      }
    } catch (eRfSel) {}

    __ps_makeLayerMaskFromSelection();
    return { layer: subjLayer, method: 'direct_selection_mask_fallback', decontaminated: false };
  }

  function __importMatteIntoMask(doc, targetLayer, mattePath, matteChannelMode, matteInvert) {
    var matteFile = new File(mattePath);
    if (!matteFile.exists) {
      throw new Error('Matte file does not exist: ' + mattePath);
    }
    var matteDoc = __ps_openWorkingDocument(matteFile);
    var srcTmpAlpha = null;
    var srcWidth = 0;
    var srcHeight = 0;
    var resized = false;
    var channelUsed = matteChannelMode;
    var transferMethod = 'applyImageEvent';
    try {
      app.activeDocument = matteDoc;
      srcWidth = Math.round(matteDoc.width.as('px'));
      srcHeight = Math.round(matteDoc.height.as('px'));
      var dstWidth = Math.round(doc.width.as('px'));
      var dstHeight = Math.round(doc.height.as('px'));
      if (srcWidth !== dstWidth || srcHeight !== dstHeight) {
        matteDoc.resizeImage(
          UnitValue(dstWidth, 'px'),
          UnitValue(dstHeight, 'px'),
          null,
          ResampleMethod.BICUBICSMOOTHER
        );
        resized = true;
      }

      var chosenNamedChannel = null;
      if (matteChannelMode === 'alpha1') {
        for (var ci = 0; ci < matteDoc.channels.length; ci++) {
          if (matteDoc.channels[ci].kind !== ChannelType.COMPONENT) {
            chosenNamedChannel = matteDoc.channels[ci].name;
            break;
          }
        }
        if (!chosenNamedChannel) {
          throw new Error('matte_channel="alpha1" requested, but no non-component alpha channel exists in matte.');
        }
        channelUsed = 'alpha1:' + chosenNamedChannel;
      } else if (matteChannelMode === 'transparency' || matteChannelMode === 'auto') {
        var trnsDetected = false;
        try {
          __ps_deselect(matteDoc);
          __ps_loadTransparencyAsSelection();
          srcTmpAlpha = matteDoc.channels.add();
          srcTmpAlpha.name = '__ps_src_matte_trns';
          srcTmpAlpha.kind = ChannelType.SELECTEDAREA;
          if (__ps_hasSelection(matteDoc)) {
            matteDoc.selection.store(srcTmpAlpha);
            var tStats = __ps_sumHistogram(srcTmpAlpha.histogram);
            if (matteChannelMode === 'transparency') {
              trnsDetected = true;
            } else if (tStats.fullPixels < tStats.totalPixels) {
              trnsDetected = true;
            }
          } else if (matteChannelMode === 'transparency') {
            var blk = new SolidColor();
            blk.rgb.red = 0; blk.rgb.green = 0; blk.rgb.blue = 0;
            matteDoc.activeChannels = [srcTmpAlpha];
            matteDoc.selection.selectAll();
            matteDoc.selection.fill(blk);
            __ps_restoreComponentChannels(matteDoc);
            trnsDetected = true;
          }
        } catch (eTrns) {
          trnsDetected = false;
        } finally {
          __ps_deselect(matteDoc);
          __ps_restoreComponentChannels(matteDoc);
        }

        if (trnsDetected && srcTmpAlpha) {
          chosenNamedChannel = srcTmpAlpha.name;
          channelUsed = 'transparency';
        } else {
          if (srcTmpAlpha) {
            try { srcTmpAlpha.remove(); } catch (eRmTmp) {}
            srcTmpAlpha = null;
          }
          channelUsed = 'luminance';
        }
      } else {
        channelUsed = 'luminance';
      }

      if (!chosenNamedChannel) {
        if (matteDoc.mode !== DocumentMode.RGB) {
          matteDoc.changeMode(ChangeMode.RGB);
        }
        if (matteDoc.layers.length > 1 || (matteDoc.activeLayer && !matteDoc.activeLayer.isBackgroundLayer)) {
          try { matteDoc.flatten(); } catch (eFlat) {}
        }
      }

      app.activeDocument = doc;
      doc.activeLayer = targetLayer;
      __ps_deselect(doc);
      __ps_makeRevealAllLayerMask();
      __ps_selectLayerMaskChannel();

      try {
        var appDesc = new ActionDescriptor();
        var calcDesc = new ActionDescriptor();
        var srcRef = new ActionReference();
        if (chosenNamedChannel) {
          srcRef.putName(__ps_c2t('Chnl'), chosenNamedChannel);
        } else {
          srcRef.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('RGB '));
          srcRef.putEnumerated(__ps_c2t('Lyr '), __ps_c2t('Ordn'), __ps_c2t('Mrgd'));
        }
        srcRef.putName(__ps_c2t('Dcmn'), matteDoc.name);
        calcDesc.putReference(__ps_c2t('T   '), srcRef);
        if (matteInvert) {
          calcDesc.putBoolean(__ps_c2t('Invr'), true);
        }
        appDesc.putObject(__ps_c2t('With'), __ps_c2t('Clcl'), calcDesc);
        executeAction(__ps_s2t('applyImageEvent'), appDesc, DialogModes.NO);
      } catch (eApp) {
        transferMethod = 'duplicate_alpha_channel';
        app.activeDocument = matteDoc;
        var transferable = null;
        if (chosenNamedChannel) {
          transferable = matteDoc.channels.getByName(chosenNamedChannel);
        } else {
          // The published workflow supplies an RGB grayscale matte. Loading its
          // red channel as a selection preserves feathered, fractional alpha.
          __ps_deselect(matteDoc);
          matteDoc.selection.load(matteDoc.channels[0], SelectionType.REPLACE);
          transferable = matteDoc.channels.add();
          transferable.name = '__ps_transfer_matte';
          matteDoc.selection.store(transferable);
        }
        var incoming = transferable.duplicate(doc);
        app.activeDocument = doc;
        doc.activeLayer = targetLayer;
        __ps_selectLayerMaskChannel();
        var black = new SolidColor();
        black.rgb.red = 0; black.rgb.green = 0; black.rgb.blue = 0;
        doc.selection.load(incoming, SelectionType.REPLACE, !matteInvert);
        doc.selection.fill(black, ColorBlendMode.NORMAL, 100, false);
        __ps_deselect(doc);
        incoming.remove();
      }

      app.activeDocument = doc;
      doc.activeLayer = targetLayer;
      __ps_restoreComponentChannels(doc);
      __ps_deselect(doc);

      return {
        mattePath: matteFile.fsName,
        sourceMatteWidthPx: srcWidth,
        sourceMatteHeightPx: srcHeight,
        resizedToDoc: resized,
        channelUsed: channelUsed,
        inverted: matteInvert ? true : false,
        transferMethod: transferMethod
      };
    } finally {
      try { matteDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (eMc) {}
      app.activeDocument = doc;
    }
  }

  var env = __ps_beginEnv();
  var doc = null;
  var reopened = null;
  var openedInput = null;
  try {
    var psVersion = __ps_assertPs268();
    if (__ps_pathKey(CFG.sourcePath) === __ps_pathKey(CFG.outputPsdPath)) {
      throw new Error('Save-As violation: source_path equals output_psd_path.');
    }
    if (CFG.mattePath && __ps_pathKey(CFG.mattePath) === __ps_pathKey(CFG.outputPsdPath)) {
      throw new Error('Save-As violation: matte_path equals output_psd_path.');
    }

    var srcFile = new File(CFG.sourcePath);
    if (!srcFile.exists) {
      throw new Error('source_path does not exist: ' + CFG.sourcePath);
    }

    // A newly opened JPEG still carries its original save format and can prompt
    // during Save As after the first smart-object edit. Use an unsaved duplicate.
    openedInput = __ps_openWorkingDocument(srcFile);
    doc = openedInput.duplicate('__ps_hair_work', false);
    openedInput.close(SaveOptions.DONOTSAVECHANGES);
    openedInput = null;
    app.activeDocument = doc;
    var docW = Math.round(doc.width.as('px'));
    var docH = Math.round(doc.height.as('px'));
    if (doc.mode !== DocumentMode.RGB) {
      doc.changeMode(ChangeMode.RGB);
    }
    __ps_deselect(doc);

    if (doc.layers.length === 1 && doc.layers[0].isBackgroundLayer) {
      doc.layers[0].isBackgroundLayer = false;
    }
    if (doc.layers.length === 1) {
      doc.activeLayer = doc.layers[0];
      if (doc.activeLayer.kind !== LayerKind.SMARTOBJECT) {
        __ps_convertActiveToSmartObject();
      }
    } else {
      var initGroup = doc.layerSets.add();
      initGroup.name = '__ps_orig_bundle';
      for (var li = doc.layers.length - 1; li >= 0; li--) {
        if (doc.layers[li] !== initGroup) {
          doc.layers[li].move(initGroup, ElementPlacement.INSIDE);
        }
      }
      doc.activeLayer = initGroup;
      __ps_convertActiveToSmartObject();
    }
    var origLayer = doc.activeLayer;
    origLayer.name = NAMES.origLayer;
    origLayer.visible = true;

    var subjLayer = origLayer.duplicate();
    subjLayer.name = NAMES.subjLayer;
    subjLayer.visible = true;

    var compGroup = doc.layerSets.add();
    compGroup.name = NAMES.compGroup;
    var darkBg = __ps_makeSolidColorFillLayer(NAMES.darkLayer, CFG.comparison.dark_hex);
    darkBg.move(compGroup, ElementPlacement.INSIDE);
    var lightBg = __ps_makeSolidColorFillLayer(NAMES.lightLayer, CFG.comparison.light_hex);
    lightBg.move(compGroup, ElementPlacement.INSIDE);
    darkBg.visible = true;
    lightBg.visible = false;
    compGroup.visible = false;

    var hairGroup = doc.layerSets.add();
    hairGroup.name = NAMES.hairGroup;
    subjLayer.move(hairGroup, ElementPlacement.INSIDE);
    compGroup.move(origLayer, ElementPlacement.PLACEBEFORE);
    hairGroup.move(compGroup, ElementPlacement.PLACEBEFORE);

    origLayer.visible = false;
    doc.activeLayer = subjLayer;

    var isolationReport = {
      requestedMode: CFG.mode,
      usedStrategy: null,
      selectSubjectMethod: null,
      selectAndMaskMethod: null,
      decontaminated: false,
      matteImport: null,
      edgeSpillMethod: null
    };

    var acquiredSelection = false;
    if (CFG.mode === 'device_select_subject' || CFG.mode === 'device_then_matte') {
      try {
        isolationReport.selectSubjectMethod = __runAutoCutoutLocal();
        acquiredSelection = __ps_hasSelection(doc);
      } catch (eCut) {
        acquiredSelection = false;
        isolationReport.selectSubjectError = String(eCut);
      }
    }

    if (CFG.mode === 'matte_import' || (!acquiredSelection && CFG.mode === 'device_then_matte' && CFG.mattePath)) {
      isolationReport.usedStrategy = CFG.mode === 'matte_import' ? 'matte_import' : 'device_then_matte_fallback';
      isolationReport.matteImport = __importMatteIntoMask(
        doc,
        subjLayer,
        CFG.mattePath,
        CFG.matteChannel,
        CFG.matteInvert
      );
    } else if (acquiredSelection) {
      isolationReport.usedStrategy = 'device_select_subject';
      if (CFG.selectAndMask && CFG.selectAndMask.enabled) {
        var refined = __runSelectAndMaskRefine(doc, hairGroup, subjLayer, CFG.selectAndMask);
        subjLayer = refined.layer;
        isolationReport.selectAndMaskMethod = refined.method;
        isolationReport.decontaminated = refined.decontaminated;
      } else {
        __ps_makeLayerMaskFromSelection();
        isolationReport.selectAndMaskMethod = 'disabled_direct_mask';
      }
      __ps_deselect(doc);
    } else {
      throw new Error('Local device Select Subject yielded an empty selection and no fallback matte_path is configured.');
    }

    doc.activeLayer = subjLayer;
    var maskCheck = __ps_inspectActiveLayerMask();
    if (!maskCheck.hasUserMask) {
      throw new Error('Subject_Isolated is missing expected native userMaskEnabled layer mask.');
    }

    if (CFG.edgeSpill && CFG.edgeSpill.enabled) {
      var bandResult = __ps_selectEdgeBandFromLayerMask(doc, subjLayer, CFG.edgeSpill.edge_band_px);
      isolationReport.edgeSpillMethod = bandResult.method;
      if (bandResult.selected) {
        doc.activeLayer = subjLayer;
        var spillLayer = __ps_makeHueSatAdjustmentLayer(
          NAMES.spillLayer,
          CFG.edgeSpill.hue,
          CFG.edgeSpill.saturation,
          CFG.edgeSpill.lightness,
          CFG.edgeSpill.opacity,
          true
        );
        spillLayer.move(subjLayer, ElementPlacement.PLACEBEFORE);
        doc.activeLayer = spillLayer;
        spillLayer.grouped = true;
        __ps_deselect(doc);
      }
    }

    __ps_setCompareStateOnDoc(
      doc,
      CFG.comparison.default_active_bg,
      NAMES.hairGroup,
      NAMES.origLayer,
      NAMES.compGroup,
      NAMES.darkLayer,
      NAMES.lightLayer
    );

    var maskStatsPreSave = __ps_readMaskHistogramStats(doc, subjLayer);
    var layerTreePreSave = __ps_inspectLayerTree(doc, doc);

    var exp = CFG.exports || {};
    var exportedFiles = {};
    var tempSideFiles = [];
    try {
      if (exp.transparent_png_path) {
        exportedFiles.transparent_png_path = __ps_exportStatePng(
          doc,
          exp.transparent_png_path,
          'transparent',
          NAMES,
          null
        );
      }
      if (exp.dark_compare_png_path) {
        exportedFiles.dark_compare_png_path = __ps_exportStatePng(
          doc,
          exp.dark_compare_png_path,
          'dark',
          NAMES,
          null
        );
      }
      if (exp.light_compare_png_path) {
        exportedFiles.light_compare_png_path = __ps_exportStatePng(
          doc,
          exp.light_compare_png_path,
          'light',
          NAMES,
          null
        );
      }

      if (exp.side_by_side_png_path) {
        var leftCompare = exportedFiles.dark_compare_png_path;
        var rightCompare = exportedFiles.light_compare_png_path;
        if (!leftCompare) {
          leftCompare = Folder.temp.fsName.replace(/\\\\/g, '/') + '/__ps_tmp_sbs_dark_' + (new Date().getTime()) + '.png';
          __ps_exportStatePng(doc, leftCompare, 'dark', NAMES, null);
          tempSideFiles.push(leftCompare);
        }
        if (!rightCompare) {
          rightCompare = Folder.temp.fsName.replace(/\\\\/g, '/') + '/__ps_tmp_sbs_light_' + (new Date().getTime()) + '.png';
          __ps_exportStatePng(doc, rightCompare, 'light', NAMES, null);
          tempSideFiles.push(rightCompare);
        }
        exportedFiles.side_by_side_png_path = __ps_buildSideBySideComparePng(
          leftCompare,
          rightCompare,
          exp.side_by_side_png_path
        );
        app.activeDocument = doc;
      }

      if (exp.hair_roi_px) {
        var roi = exp.hair_roi_px;
        if (roi.x + roi.width > docW || roi.y + roi.height > docH) {
          throw new Error(
            'exports.hair_roi_px (' + roi.x + ',' + roi.y + ',' + roi.width + 'x' + roi.height +
            ') exceeds document bounds (' + docW + 'x' + docH + ').'
          );
        }
        if (exp.crop_source_png_path) {
          exportedFiles.crop_source_png_path = __ps_exportStatePng(
            doc, exp.crop_source_png_path, 'source', NAMES, roi
          );
        }
        if (exp.crop_dark_png_path) {
          exportedFiles.crop_dark_png_path = __ps_exportStatePng(
            doc, exp.crop_dark_png_path, 'dark', NAMES, roi
          );
        }
        if (exp.crop_light_png_path) {
          exportedFiles.crop_light_png_path = __ps_exportStatePng(
            doc, exp.crop_light_png_path, 'light', NAMES, roi
          );
        }
        if (exp.crop_transparent_png_path) {
          exportedFiles.crop_transparent_png_path = __ps_exportStatePng(
            doc, exp.crop_transparent_png_path, 'transparent', NAMES, roi
          );
        }
      }
    } finally {
      for (var ti = 0; ti < tempSideFiles.length; ti++) {
        try { new File(tempSideFiles[ti]).remove(); } catch (eRmT) {}
      }
    }

    __ps_setCompareStateOnDoc(doc, CFG.comparison.default_active_bg, NAMES.hairGroup,
      NAMES.origLayer, NAMES.compGroup, NAMES.darkLayer, NAMES.lightLayer);
    var savedPsdPath = __ps_saveAsPsd(doc, CFG.outputPsdPath);
    doc.close(SaveOptions.DONOTSAVECHANGES);
    doc = null;

    var persistence = { verified: false };
    if (CFG.verifyReopen) {
      reopened = app.open(new File(savedPsdPath));
      app.activeDocument = reopened;
      var roOrig = __ps_findLayerRecursive(reopened, NAMES.origLayer);
      var roHairGroup = __ps_findLayerRecursive(reopened, NAMES.hairGroup);
      var roSubj = __ps_findLayerRecursive(reopened, NAMES.subjLayer);
      var roSpill = __ps_findLayerRecursive(reopened, NAMES.spillLayer);
      var roComp = __ps_findLayerRecursive(reopened, NAMES.compGroup);
      var roDark = __ps_findLayerRecursive(reopened, NAMES.darkLayer);
      var roLight = __ps_findLayerRecursive(reopened, NAMES.lightLayer);
      var maskStatsAfterReopen = roSubj ? __ps_readMaskHistogramStats(reopened, roSubj) : null;
      var spillStatsAfterReopen = roSpill ? __ps_readMaskHistogramStats(reopened, roSpill) : null;
      var hasMaskedSpill = !!(spillStatsAfterReopen && spillStatsAfterReopen.userMaskEnabled &&
        spillStatsAfterReopen.fgCoverageRatio > 0 && spillStatsAfterReopen.fgCoverageRatio < 0.25);
      var layerTreeAfterReopen = __ps_inspectLayerTree(reopened, reopened);
      persistence = {
        verified: !!(
          roOrig && roOrig.kind === LayerKind.SMARTOBJECT &&
          roHairGroup && roHairGroup.typename === 'LayerSet' &&
          roSubj && maskStatsAfterReopen && maskStatsAfterReopen.hasUserMask && maskStatsAfterReopen.userMaskEnabled &&
          roComp && roDark && roLight &&
          (!CFG.edgeSpill.enabled || hasMaskedSpill)
        ),
        originalSoIntact: !!(roOrig && roOrig.kind === LayerKind.SMARTOBJECT),
        hairIsolationGroupPresent: !!(roHairGroup && roHairGroup.typename === 'LayerSet'),
        subjectHasEditableUserMask: !!(maskStatsAfterReopen && maskStatsAfterReopen.hasUserMask && maskStatsAfterReopen.userMaskEnabled),
        edgeSpillClippedLayerPresent: roSpill ? !!(roSpill.grouped) : false,
        edgeSpillMaskedLayerPresent: hasMaskedSpill,
        edgeSpillMaskStats: spillStatsAfterReopen,
        comparisonBackgroundsPresent: !!(roComp && roDark && roLight),
        maskStatsAfterReopen: maskStatsAfterReopen,
        layerTreeAfterReopen: layerTreeAfterReopen
      };
      reopened.close(SaveOptions.DONOTSAVECHANGES);
      reopened = null;
    }

    return __ps_jsonStringify({
      ok: true,
      action: CFG.action,
      photoshopVersion: psVersion,
      strictLocalDevice: CFG.strictLocalDevice,
      cloudSelectSubjectInvoked: false,
      documentWidthPx: docW,
      documentHeightPx: docH,
      sourcePath: srcFile.fsName,
      outputPsdPath: savedPsdPath,
      isolation: isolationReport,
      maskStatsPreSave: maskStatsPreSave,
      layerTreePreSave: layerTreePreSave,
      exportedFiles: exportedFiles,
      persistence: persistence
    });
  } finally {
    if (reopened) { try { reopened.close(SaveOptions.DONOTSAVECHANGES); } catch (eR1) {} }
    if (doc) { try { doc.close(SaveOptions.DONOTSAVECHANGES); } catch (eD1) {} }
    if (openedInput) { try { openedInput.close(SaveOptions.DONOTSAVECHANGES); } catch (eI1) {} }
    __ps_endEnv(env);
  }
})();
`;
}

/**
 * Pure ES3 ExtendScript helper block injected into Photoshop 26.8 fixed templates.
 *
 * Strictly avoids ES6+ syntax (let/const/arrow/template literals/Object.keys)
 * so Photoshop's ExtendScript engine parses and executes deterministically.
 */

export const JSX_COMMON_HELPERS = `
function __ps_c2t(s) {
  return charIDToTypeID(s);
}

function __ps_s2t(s) {
  return stringIDToTypeID(s);
}

function __ps_jsonEscape(str) {
  var out = '"';
  var i, ch, code;
  for (i = 0; i < str.length; i++) {
    ch = str.charAt(i);
    code = str.charCodeAt(i);
    if (ch === '\\\\') {
      out += '\\\\\\\\';
    } else if (ch === '"') {
      out += '\\\\"';
    } else if (ch === '\\n') {
      out += '\\\\n';
    } else if (ch === '\\r') {
      out += '\\\\r';
    } else if (ch === '\\t') {
      out += '\\\\t';
    } else if (ch === '\\b') {
      out += '\\\\b';
    } else if (ch === '\\f') {
      out += '\\\\f';
    } else if (code < 32) {
      var hex = code.toString(16);
      out += '\\\\u' + ('0000' + hex).slice(-4);
    } else {
      out += ch;
    }
  }
  return out + '"';
}

function __ps_jsonStringify(value) {
  if (value === null || typeof value === 'undefined') {
    return 'null';
  }
  var t = typeof value;
  if (t === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (t === 'number') {
    return isFinite(value) ? String(value) : 'null';
  }
  if (t === 'string') {
    return __ps_jsonEscape(value);
  }
  if (value instanceof Array) {
    var items = [];
    for (var i = 0; i < value.length; i++) {
      items.push(__ps_jsonStringify(value[i]));
    }
    return '[' + items.join(',') + ']';
  }
  if (t === 'object') {
    var pairs = [];
    for (var key in value) {
      if (!value.hasOwnProperty(key)) {
        continue;
      }
      if (typeof value[key] === 'undefined' || typeof value[key] === 'function') {
        continue;
      }
      pairs.push(__ps_jsonEscape(String(key)) + ':' + __ps_jsonStringify(value[key]));
    }
    return '{' + pairs.join(',') + '}';
  }
  return 'null';
}

function __ps_assertPs268() {
  var ver = String(app.version || '');
  if (!/^26[.]8(?:[.]|$)/.test(ver)) {
    throw new Error('Expected Adobe Photoshop 26.8.x, found: ' + ver);
  }
  return ver;
}

function __ps_beginEnv() {
  var prev = {
    dialogs: app.displayDialogs,
    rulerUnits: app.preferences.rulerUnits
  };
  app.displayDialogs = DialogModes.NO;
  app.preferences.rulerUnits = Units.PIXELS;
  return prev;
}

function __ps_endEnv(prev) {
  if (!prev) {
    return;
  }
  try { app.preferences.rulerUnits = prev.rulerUnits; } catch (e1) {}
  try { app.displayDialogs = prev.dialogs; } catch (e2) {}
}

function __ps_ensureFolderChain(folderObj) {
  if (!folderObj) {
    return;
  }
  if (folderObj.exists) {
    return;
  }
  var parent = folderObj.parent;
  if (parent && !parent.exists && parent.fsName !== folderObj.fsName) {
    __ps_ensureFolderChain(parent);
  }
  folderObj.create();
}

function __ps_ensureParentFolder(filePath) {
  var f = new File(filePath);
  if (f.parent) {
    __ps_ensureFolderChain(f.parent);
  }
  return f;
}

function __ps_pathKey(filePath) {
  var fsName = String(filePath || '');
  try {
    fsName = new File(fsName).fsName;
  } catch (e) {}
  return fsName.replace(/\\\\/g, '/').toLowerCase();
}

function __ps_openWorkingDocument(file) {
  var target = __ps_pathKey(file.fsName);
  for (var i = 0; i < app.documents.length; i++) {
    var existingDoc = app.documents[i];
    var existingPath = null;
    try { existingPath = __ps_pathKey(existingDoc.fullName.fsName); } catch (eUnsaved) {}
    if (existingPath === target) {
      throw new Error('Close the already-open input document before processing its saved file: ' + file.fsName);
    }
  }
  return app.open(file);
}

function __ps_hexToRgb(hex) {
  var clean = String(hex || '#000000').replace(/^#/, '');
  return {
    r: parseInt(clean.substring(0, 2), 16),
    g: parseInt(clean.substring(2, 4), 16),
    b: parseInt(clean.substring(4, 6), 16)
  };
}

function __ps_hasSelection(doc) {
  try {
    var b = doc.selection.bounds;
    return !!(b && b.length === 4);
  } catch (e) {
    return false;
  }
}

function __ps_deselect(doc) {
  try {
    doc.selection.deselect();
  } catch (e) {}
}

function __ps_findLayerRecursive(container, targetName) {
  if (!container || !container.layers) {
    return null;
  }
  for (var i = 0; i < container.layers.length; i++) {
    var layer = container.layers[i];
    if (layer.name === targetName) {
      return layer;
    }
    if (layer.typename === 'LayerSet') {
      var nested = __ps_findLayerRecursive(layer, targetName);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

function __ps_inspectActiveLayerMask() {
  var hasMask = false;
  var userMaskEnabled = false;
  try {
    var ref = new ActionReference();
    ref.putEnumerated(__ps_c2t('Lyr '), __ps_c2t('Ordn'), __ps_c2t('Trgt'));
    var desc = executeActionGet(ref);
    if (desc.hasKey(__ps_s2t('hasUserMask'))) {
      hasMask = desc.getBoolean(__ps_s2t('hasUserMask'));
    }
    if (desc.hasKey(__ps_s2t('userMaskEnabled'))) {
      userMaskEnabled = desc.getBoolean(__ps_s2t('userMaskEnabled'));
    } else if (desc.hasKey(__ps_c2t('UsrM'))) {
      userMaskEnabled = desc.getBoolean(__ps_c2t('UsrM'));
    }
  } catch (e) {
    hasMask = false;
    userMaskEnabled = false;
  }
  return {
    hasUserMask: hasMask,
    userMaskEnabled: userMaskEnabled
  };
}

function __ps_deleteActiveLayerMaskIfAny() {
  var info = __ps_inspectActiveLayerMask();
  if (!info.hasUserMask) {
    return false;
  }
  try {
    var desc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('Msk '));
    desc.putReference(__ps_c2t('null'), ref);
    executeAction(__ps_c2t('Dlt '), desc, DialogModes.NO);
    return true;
  } catch (e) {
    return false;
  }
}

function __ps_makeLayerMaskFromSelection() {
  __ps_deleteActiveLayerMaskIfAny();
  var desc = new ActionDescriptor();
  desc.putClass(__ps_s2t('new'), __ps_s2t('channel'));
  var atRef = new ActionReference();
  atRef.putEnumerated(__ps_s2t('channel'), __ps_s2t('channel'), __ps_s2t('mask'));
  desc.putReference(__ps_s2t('at'), atRef);
  desc.putEnumerated(__ps_s2t('using'), __ps_s2t('userMaskEnabled'), __ps_s2t('revealSelection'));
  executeAction(__ps_s2t('make'), desc, DialogModes.NO);
}

function __ps_makeRevealAllLayerMask() {
  __ps_deleteActiveLayerMaskIfAny();
  var desc = new ActionDescriptor();
  desc.putClass(__ps_s2t('new'), __ps_s2t('channel'));
  var atRef = new ActionReference();
  atRef.putEnumerated(__ps_s2t('channel'), __ps_s2t('channel'), __ps_s2t('mask'));
  desc.putReference(__ps_s2t('at'), atRef);
  desc.putEnumerated(__ps_s2t('using'), __ps_s2t('userMaskEnabled'), __ps_s2t('revealAll'));
  executeAction(__ps_s2t('make'), desc, DialogModes.NO);
}

function __ps_selectLayerMaskChannel() {
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('Msk '));
  desc.putReference(__ps_c2t('null'), ref);
  desc.putBoolean(__ps_c2t('MkVs'), false);
  executeAction(__ps_c2t('slct'), desc, DialogModes.NO);
}

function __ps_setMaskChannelVisibleOnly(makeVisible) {
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('Msk '));
  desc.putReference(__ps_c2t('null'), ref);
  desc.putBoolean(__ps_c2t('MkVs'), makeVisible ? true : false);
  executeAction(__ps_c2t('slct'), desc, DialogModes.NO);
}

function __ps_restoreComponentChannels(doc) {
  try {
    doc.activeChannels = doc.componentChannels;
  } catch (e) {}
}

function __ps_loadLayerMaskAsSelection() {
  var desc = new ActionDescriptor();
  var toRef = new ActionReference();
  toRef.putProperty(__ps_c2t('Chnl'), __ps_c2t('fsel'));
  desc.putReference(__ps_c2t('null'), toRef);
  var fromRef = new ActionReference();
  fromRef.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('Msk '));
  desc.putReference(__ps_c2t('T   '), fromRef);
  executeAction(__ps_c2t('setd'), desc, DialogModes.NO);
}

function __ps_loadTransparencyAsSelection() {
  var desc = new ActionDescriptor();
  var toRef = new ActionReference();
  toRef.putProperty(__ps_c2t('Chnl'), __ps_c2t('fsel'));
  desc.putReference(__ps_c2t('null'), toRef);
  var fromRef = new ActionReference();
  fromRef.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('Trns'));
  desc.putReference(__ps_c2t('T   '), fromRef);
  executeAction(__ps_c2t('setd'), desc, DialogModes.NO);
}

function __ps_sumHistogram(hist) {
  var zeroPixels = hist && hist.length > 0 ? Number(hist[0]) : 0;
  var fullPixels = hist && hist.length >= 256 ? Number(hist[255]) : 0;
  var partialPixels = 0;
  var totalPixels = 0;
  if (hist) {
    for (var i = 0; i < hist.length; i++) {
      var c = Number(hist[i]);
      totalPixels += c;
      if (i > 0 && i < 255) {
        partialPixels += c;
      }
    }
  }
  return {
    totalPixels: totalPixels,
    zeroPixels: zeroPixels,
    partialPixels: partialPixels,
    fullPixels: fullPixels,
    fgCoverageRatio: totalPixels > 0 ? Math.round(((fullPixels + partialPixels) / totalPixels) * 10000) / 10000 : 0,
    softEdgeRatio: totalPixels > 0 ? Math.round((partialPixels / totalPixels) * 10000) / 10000 : 0
  };
}

function __ps_readMaskHistogramStats(doc, targetLayer) {
  app.activeDocument = doc;
  if (targetLayer) {
    doc.activeLayer = targetLayer;
  }
  var maskInfo = __ps_inspectActiveLayerMask();
  if (!maskInfo.hasUserMask) {
    return {
      hasUserMask: false,
      userMaskEnabled: false,
      totalPixels: 0,
      zeroPixels: 0,
      partialPixels: 0,
      fullPixels: 0,
      fgCoverageRatio: 0,
      softEdgeRatio: 0
    };
  }
  var tmpChan = null;
  var stats = null;
  try {
    tmpChan = doc.channels.add();
    tmpChan.name = '__ps_tmp_mask_hist';
    tmpChan.kind = ChannelType.SELECTEDAREA;
    doc.activeChannels = [tmpChan];
    var appDesc = new ActionDescriptor();
    var calcDesc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putEnumerated(__ps_c2t('Chnl'), __ps_c2t('Chnl'), __ps_c2t('Msk '));
    ref.putEnumerated(__ps_c2t('Lyr '), __ps_c2t('Ordn'), __ps_c2t('Trgt'));
    calcDesc.putReference(__ps_c2t('T   '), ref);
    appDesc.putObject(__ps_c2t('With'), __ps_c2t('Clcl'), calcDesc);
    executeAction(__ps_s2t('applyImageEvent'), appDesc, DialogModes.NO);
    stats = __ps_sumHistogram(tmpChan.histogram);
  } catch (eApp) {
    try {
      doc.activeLayer = targetLayer;
      __ps_loadLayerMaskAsSelection();
      if (tmpChan) {
        try { tmpChan.remove(); } catch (eRem1) {}
        tmpChan = null;
      }
      tmpChan = doc.channels.add();
      tmpChan.name = '__ps_tmp_mask_hist';
      tmpChan.kind = ChannelType.SELECTEDAREA;
      doc.selection.store(tmpChan);
      stats = __ps_sumHistogram(tmpChan.histogram);
    } catch (eSel) {
      stats = {
        totalPixels: 0,
        zeroPixels: 0,
        partialPixels: 0,
        fullPixels: 0,
        fgCoverageRatio: 0,
        softEdgeRatio: 0,
        histogramError: String(eSel)
      };
    }
  } finally {
    if (tmpChan) {
      try { tmpChan.remove(); } catch (eRem2) {}
    }
    __ps_deselect(doc);
    doc.activeLayer = targetLayer;
    __ps_restoreComponentChannels(doc);
  }
  stats.hasUserMask = maskInfo.hasUserMask;
  stats.userMaskEnabled = maskInfo.userMaskEnabled;
  return stats;
}

function __ps_convertActiveToSmartObject() {
  executeAction(__ps_s2t('newPlacedLayer'), new ActionDescriptor(), DialogModes.NO);
  return app.activeDocument.activeLayer;
}

function __ps_makeSolidColorFillLayer(name, hexColor) {
  __ps_deselect(app.activeDocument);
  var rgb = __ps_hexToRgb(hexColor);
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putClass(__ps_s2t('contentLayer'));
  desc.putReference(__ps_c2t('null'), ref);
  var using = new ActionDescriptor();
  var typeDesc = new ActionDescriptor();
  var colorDesc = new ActionDescriptor();
  colorDesc.putDouble(__ps_c2t('Rd  '), rgb.r);
  colorDesc.putDouble(__ps_c2t('Grn '), rgb.g);
  colorDesc.putDouble(__ps_c2t('Bl  '), rgb.b);
  typeDesc.putObject(__ps_c2t('Clr '), __ps_c2t('RGBC'), colorDesc);
  using.putObject(__ps_c2t('Type'), __ps_s2t('solidColorLayer'), typeDesc);
  desc.putObject(__ps_c2t('Usng'), __ps_s2t('contentLayer'), using);
  executeAction(__ps_c2t('Mk  '), desc, DialogModes.NO);
  var layer = app.activeDocument.activeLayer;
  layer.name = name;
  return layer;
}

function __ps_makeHueSatAdjustmentLayer(name, hue, saturation, lightness, opacity, grouped) {
  var desc = new ActionDescriptor();
  var ref = new ActionReference();
  ref.putClass(__ps_s2t('adjustmentLayer'));
  desc.putReference(__ps_s2t('null'), ref);
  var using = new ActionDescriptor();
  var typeDesc = new ActionDescriptor();
  typeDesc.putEnumerated(__ps_s2t('presetKind'), __ps_s2t('presetKindType'), __ps_s2t('presetKindCustom'));
  typeDesc.putBoolean(__ps_c2t('Clrz'), false);
  var adjustments = new ActionList();
  var adjustment = new ActionDescriptor();
  adjustment.putInteger(__ps_c2t('H   '), Math.round(hue));
  adjustment.putInteger(__ps_c2t('Strt'), Math.round(saturation));
  adjustment.putInteger(__ps_c2t('Lght'), Math.round(lightness));
  adjustments.putObject(__ps_c2t('Hsrt'), adjustment);
  typeDesc.putList(__ps_c2t('Adjs'), adjustments);
  using.putObject(__ps_s2t('type'), __ps_s2t('hueSaturation'), typeDesc);
  desc.putObject(__ps_s2t('using'), __ps_s2t('adjustmentLayer'), using);
  executeAction(__ps_s2t('make'), desc, DialogModes.NO);
  var layer = app.activeDocument.activeLayer;
  layer.name = name;
  layer.grouped = grouped ? true : false;
  layer.opacity = opacity;
  return layer;
}

function __ps_selectEdgeBandFromLayerMask(doc, targetLayer, edgeBandPx) {
  app.activeDocument = doc;
  doc.activeLayer = targetLayer;
  __ps_deselect(doc);
  __ps_loadLayerMaskAsSelection();
  if (!__ps_hasSelection(doc)) {
    return { selected: false, method: 'empty_mask' };
  }
  var fullChan = null;
  var coreChan = null;
  var method = 'contract_diminish';
  try {
    fullChan = doc.channels.add();
    fullChan.name = '__ps_tmp_edge_full';
    fullChan.kind = ChannelType.SELECTEDAREA;
    doc.selection.store(fullChan);

    var contractedOk = false;
    try {
      doc.selection.contract(edgeBandPx);
      contractedOk = __ps_hasSelection(doc);
    } catch (eCon) {
      contractedOk = false;
    }

    if (contractedOk) {
      coreChan = doc.channels.add();
      coreChan.name = '__ps_tmp_edge_core';
      coreChan.kind = ChannelType.SELECTEDAREA;
      doc.selection.store(coreChan);
      doc.selection.load(fullChan, SelectionType.REPLACE);
      doc.selection.load(coreChan, SelectionType.DIMINISH);
      if (!__ps_hasSelection(doc)) {
        doc.selection.load(fullChan, SelectionType.REPLACE);
        try {
          doc.selection.border(Math.max(1, Math.round(edgeBandPx)));
          method = 'border_fallback';
        } catch (eBord1) {
          method = 'full_mask_fallback';
        }
      }
    } else {
      doc.selection.load(fullChan, SelectionType.REPLACE);
      try {
        doc.selection.border(Math.max(1, Math.round(edgeBandPx)));
        method = 'border_fallback';
      } catch (eBord2) {
        method = 'full_mask_fallback';
      }
    }
    return { selected: __ps_hasSelection(doc), method: method };
  } finally {
    if (coreChan) {
      try { coreChan.remove(); } catch (eC) {}
    }
    if (fullChan) {
      try { fullChan.remove(); } catch (eF) {}
    }
    __ps_restoreComponentChannels(doc);
  }
}

function __ps_saveAsPsd(doc, outputPsdPath) {
  var outFile = __ps_ensureParentFolder(outputPsdPath);
  var opts = new PhotoshopSaveOptions();
  opts.layers = true;
  opts.alphaChannels = true;
  opts.annotations = true;
  opts.embedColorProfile = true;
  opts.spotColors = true;
  try {
    opts.maximizeCompatibility = QueryStateType.ALWAYS;
  } catch (eMax) {}
  if (outFile.exists) {
    throw new Error('Choose a new PSD output path: ' + outFile.fsName);
  }
  doc.saveAs(outFile, opts, true, Extension.LOWERCASE);
  return outFile.fsName;
}

function __ps_preparePngExportDup(doc) {
  var dup = doc.duplicate(doc.name + '__ps_export_tmp', false);
  app.activeDocument = dup;
  if (dup.bitsPerChannel !== BitsPerChannelType.EIGHT) {
    dup.bitsPerChannel = BitsPerChannelType.EIGHT;
  }
  if (dup.mode !== DocumentMode.RGB) {
    dup.changeMode(ChangeMode.RGB);
  }
  return dup;
}

function __ps_savePngFile(dup, outPngPath) {
  var outFile = __ps_ensureParentFolder(outPngPath);
  var pngOpts = new PNGSaveOptions();
  pngOpts.compression = 6;
  pngOpts.interlaced = false;
  dup.saveAs(outFile, pngOpts, true, Extension.LOWERCASE);
  return outFile.fsName;
}

function __ps_setCompareStateOnDoc(targetDoc, mode, groupName, origName, compName, darkName, lightName) {
  var orig = __ps_findLayerRecursive(targetDoc, origName);
  var hairGroup = __ps_findLayerRecursive(targetDoc, groupName);
  var compGroup = __ps_findLayerRecursive(targetDoc, compName);
  var darkLayer = __ps_findLayerRecursive(targetDoc, darkName);
  var lightLayer = __ps_findLayerRecursive(targetDoc, lightName);

  if (mode === 'source') {
    if (hairGroup) hairGroup.visible = false;
    if (compGroup) compGroup.visible = false;
    if (orig) orig.visible = true;
  } else if (mode === 'transparent') {
    if (orig) orig.visible = false;
    if (compGroup) compGroup.visible = false;
    if (hairGroup) hairGroup.visible = true;
  } else if (mode === 'dark') {
    if (orig) orig.visible = false;
    if (hairGroup) hairGroup.visible = true;
    if (compGroup) compGroup.visible = true;
    if (darkLayer) darkLayer.visible = true;
    if (lightLayer) lightLayer.visible = false;
  } else if (mode === 'light') {
    if (orig) orig.visible = false;
    if (hairGroup) hairGroup.visible = true;
    if (compGroup) compGroup.visible = true;
    if (darkLayer) darkLayer.visible = false;
    if (lightLayer) lightLayer.visible = true;
  }
}

function __ps_exportStatePng(doc, outPngPath, mode, names, roiPx) {
  var dup = __ps_preparePngExportDup(doc);
  try {
    __ps_setCompareStateOnDoc(
      dup,
      mode,
      names.hairGroup,
      names.origLayer,
      names.compGroup,
      names.darkLayer,
      names.lightLayer
    );
    if (roiPx) {
      dup.crop([roiPx.x, roiPx.y, roiPx.x + roiPx.width, roiPx.y + roiPx.height]);
    }
    if (mode === 'transparent') {
      var comp = __ps_findLayerRecursive(dup, names.compGroup);
      if (comp) { try { comp.remove(); } catch (eRm1) {} }
      var orig = __ps_findLayerRecursive(dup, names.origLayer);
      if (orig) { try { orig.remove(); } catch (eRm2) {} }
      if (dup.layers.length > 1) {
        try { dup.mergeVisibleLayers(); } catch (eMv) {}
      }
    } else {
      dup.flatten();
    }
    return __ps_savePngFile(dup, outPngPath);
  } finally {
    dup.close(SaveOptions.DONOTSAVECHANGES);
    app.activeDocument = doc;
  }
}

function __ps_buildSideBySideComparePng(leftPath, rightPath, outPngPath) {
  var leftFile = new File(leftPath);
  var rightFile = new File(rightPath);
  var leftDoc = __ps_openWorkingDocument(leftFile);
  var rightDoc = null;
  var canvasDoc = null;
  var gap = 8;
  try {
    var w = Math.round(leftDoc.width.as('px'));
    var h = Math.round(leftDoc.height.as('px'));
    rightDoc = __ps_openWorkingDocument(rightFile);

    canvasDoc = app.documents.add(
      UnitValue(w * 2 + gap, 'px'),
      UnitValue(h, 'px'),
      leftDoc.resolution || 72,
      '__ps_side_by_side_tmp',
      NewDocumentMode.RGB,
      DocumentFill.BACKGROUNDCOLOR
    );
    app.activeDocument = canvasDoc;

    var bgColor = new SolidColor();
    bgColor.rgb.red = 20;
    bgColor.rgb.green = 20;
    bgColor.rgb.blue = 20;
    canvasDoc.selection.selectAll();
    canvasDoc.selection.fill(bgColor);
    __ps_deselect(canvasDoc);

    app.activeDocument = leftDoc;
    var left = leftDoc.activeLayer.duplicate(canvasDoc, ElementPlacement.PLACEATBEGINNING);
    app.activeDocument = canvasDoc;
    var leftBounds = left.bounds;
    left.translate(-leftBounds[0].as('px'), -leftBounds[1].as('px'));

    app.activeDocument = rightDoc;
    var right = rightDoc.activeLayer.duplicate(canvasDoc, ElementPlacement.PLACEATBEGINNING);
    app.activeDocument = canvasDoc;
    var rightBounds = right.bounds;
    right.translate(w + gap - rightBounds[0].as('px'), -rightBounds[1].as('px'));

    canvasDoc.flatten();
    return __ps_savePngFile(canvasDoc, outPngPath);
  } finally {
    if (canvasDoc) { try { canvasDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (eC) {} }
    if (rightDoc) { try { rightDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (eR) {} }
    try { leftDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (eL) {}
  }
}

function __ps_inspectLayerTree(doc, container) {
  var items = [];
  if (!container || !container.layers) {
    return items;
  }
  for (var i = 0; i < container.layers.length; i++) {
    var layer = container.layers[i];
    var entry = {
      name: layer.name,
      typename: layer.typename,
      visible: layer.visible,
      opacity: Math.round(layer.opacity * 100) / 100,
      grouped: false,
      kind: null,
      hasUserMask: false,
      userMaskEnabled: false
    };
    if (layer.typename === 'ArtLayer') {
      entry.grouped = layer.grouped ? true : false;
      entry.kind = String(layer.kind);
      doc.activeLayer = layer;
      var maskInfo = __ps_inspectActiveLayerMask();
      entry.hasUserMask = maskInfo.hasUserMask;
      entry.userMaskEnabled = maskInfo.userMaskEnabled;
    } else if (layer.typename === 'LayerSet') {
      doc.activeLayer = layer;
      var setMaskInfo = __ps_inspectActiveLayerMask();
      entry.hasUserMask = setMaskInfo.hasUserMask;
      entry.userMaskEnabled = setMaskInfo.userMaskEnabled;
      entry.children = __ps_inspectLayerTree(doc, layer);
    }
    items.push(entry);
  }
  return items;
}
`;

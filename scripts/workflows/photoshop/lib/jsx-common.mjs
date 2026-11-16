import path from 'node:path';

/**
 * Safely embed a JS value as an ExtendScript literal via JSON.parse-equivalent ES3 literals.
 * Never allows raw unescaped script strings to be injected as executable code.
 */
export function jsxLiteral(value) {
  return JSON.stringify(value);
}

/**
 * Convert Windows or POSIX paths into forward-slash paths suitable for ExtendScript File(...).
 */
export function toExtendScriptPath(filePath) {
  return path.resolve(String(filePath)).replace(/\\/g, '/');
}

/**
 * Solve 8x8 linear system (Gaussian elimination with partial pivoting) for 2D projective homography
 * mapping unit square (0,0)->tl, (1,0)->tr, (1,1)->br, (0,1)->bl to pixel quad corners.
 */
export function computeProjectiveHomography(tl, tr, br, bl) {
  const src = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const dst = [tl, tr, br, bl];
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = src[i];
    const [x, y] = dst[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(A[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-10) {
      throw new Error('Degenerate reference quad: cannot solve projective homography');
    }
    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }
    const diag = A[col][col];
    for (let j = col; j < n; j++) A[col][j] /= diag;
    b[col] /= diag;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let j = col; j < n; j++) A[row][j] -= factor * A[col][j];
      b[row] -= factor * b[col];
    }
  }
  return b; // [h0..h7]
}

export function applyHomography(h, u, v) {
  const denom = h[6] * u + h[7] * v + 1;
  if (Math.abs(denom) < 1e-9) {
    throw new Error('Homography projection singularity near infinity');
  }
  return [(h[0] * u + h[1] * v + h[2]) / denom, (h[3] * u + h[4] * v + h[5]) / denom];
}

/**
 * Compute 16 (4x4 row-major) cubic Bezier envelope control points for Photoshop customEnvelopeWarp.
 * Middle curve handles incorporate optional curvature sag/bulge scaled by 4/3 so the cubic midpoint
 * hits the exact requested pixel sag/bulge.
 */
export function buildEnvelope4x4Mesh(quadPx, curvature = {}) {
  const h = computeProjectiveHomography(quadPx.tl, quadPx.tr, quadPx.br, quadPx.bl);
  const topSag = curvature.top_sag_px ?? 0;
  const bottomSag = curvature.bottom_sag_px ?? 0;
  const leftBulge = curvature.left_bulge_px ?? 0;
  const rightBulge = curvature.right_bulge_px ?? 0;

  // Direction vectors along edges for perpendicular sag/bulge displacement
  const topEdge = [quadPx.tr[0] - quadPx.tl[0], quadPx.tr[1] - quadPx.tl[1]];
  const leftEdge = [quadPx.bl[0] - quadPx.tl[0], quadPx.bl[1] - quadPx.tl[1]];
  const unitNormal = (dx, dy) => {
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  };
  const topNorm = unitNormal(topEdge[0], topEdge[1]); // points inward/down roughly
  const sideNorm = unitNormal(-leftEdge[0], -leftEdge[1]); // points right roughly

  const mesh = [];
  for (let r = 0; r < 4; r++) {
    const v = r / 3;
    const isInteriorU = (c) => c === 1 || c === 2;
    const isInteriorV = r === 1 || r === 2;
    for (let c = 0; c < 4; c++) {
      const u = c / 3;
      const [px, py] = applyHomography(h, u, v);
      let dx = 0;
      let dy = 0;
      if (isInteriorU(c)) {
        const sagV = (1 - v) * topSag + v * bottomSag;
        const handleScale = (4 / 3) * sagV;
        dx += topNorm[0] * handleScale;
        dy += topNorm[1] * handleScale;
      }
      if (isInteriorV) {
        const bulgeU = (1 - u) * leftBulge + u * rightBulge;
        const handleScale = (4 / 3) * bulgeU;
        dx += sideNorm[0] * handleScale;
        dy += sideNorm[1] * handleScale;
      }
      mesh.push([Number((px + dx).toFixed(3)), Number((py + dy).toFixed(3))]);
    }
  }
  return mesh;
}

/**
 * Shared ES3-safe ExtendScript runtime helpers injected at the top of fixed JSX templates.
 */
export const JSX_COMMON_HELPERS = `
function __s2t(s) { return app.stringIDToTypeID(s); }
function __c2t(c) { return app.charIDToTypeID(c); }

function __ps_jsonEscape(str) {
  var s = String(str);
  var out = '"';
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var code = s.charCodeAt(i);
    if (ch === '\\\\') out += '\\\\\\\\';
    else if (ch === '"') out += '\\\\"';
    else if (ch === '\\n') out += '\\\\n';
    else if (ch === '\\r') out += '\\\\r';
    else if (ch === '\\t') out += '\\\\t';
    else if (code < 32) {
      var hex = code.toString(16);
      out += '\\\\u' + ('0000' + hex).slice(-4);
    } else out += ch;
  }
  return out + '"';
}

function __ps_jsonStringify(val) {
  if (val === null || typeof val === 'undefined') return 'null';
  var t = typeof val;
  if (t === 'boolean') return val ? 'true' : 'false';
  if (t === 'number') return isFinite(val) ? String(val) : 'null';
  if (t === 'string') return __ps_jsonEscape(val);
  if (val instanceof Array) {
    var arrParts = [];
    for (var i = 0; i < val.length; i++) arrParts.push(__ps_jsonStringify(val[i]));
    return '[' + arrParts.join(',') + ']';
  }
  var objParts = [];
  for (var k in val) {
    if (val.hasOwnProperty(k) && typeof val[k] !== 'function' && typeof val[k] !== 'undefined') {
      objParts.push(__ps_jsonEscape(k) + ':' + __ps_jsonStringify(val[k]));
    }
  }
  return '{' + objParts.join(',') + '}';
}

function __ps_beginEnv() {
  var prevDialogs = app.displayDialogs;
  var prevUnits = app.preferences.rulerUnits;
  app.displayDialogs = DialogModes.NO;
  app.preferences.rulerUnits = Units.PIXELS;
  return { prevDialogs: prevDialogs, prevUnits: prevUnits };
}

function __ps_endEnv(snap) {
  try {
    if (snap && snap.prevDialogs) app.displayDialogs = snap.prevDialogs;
    if (snap && snap.prevUnits) app.preferences.rulerUnits = snap.prevUnits;
  } catch (e) {}
}

function __ps_assertPs268() {
  var v = String(app.version || '');
  if (!/^26[.]8(?:[.]|$)/.test(v)) {
    throw new Error('HOST_VERSION_MISMATCH: expected Photoshop 26.8, got ' + v);
  }
  return v;
}

function __ps_normPath(p) {
  if (!p) return '';
  try {
    return String(new File(String(p)).fsName).replace(/\\\\/g, '/').toLowerCase();
  } catch (e) {
    return String(p).replace(/\\\\/g, '/').toLowerCase();
  }
}

function __ps_ensureParentDir(filePath) {
  var f = new File(String(filePath));
  if (f.parent && !f.parent.exists) f.parent.create();
  return f;
}

function __ps_assertDistinctPath(pathA, pathB, msg) {
  if (__ps_normPath(pathA) === __ps_normPath(pathB)) {
    throw new Error('NON_DESTRUCTIVE_SAVE_VIOLATION: ' + (msg || 'output matches source path'));
  }
}

function __ps_docInfo(doc) {
  var fullPath = '';
  try { fullPath = doc.fullName ? String(doc.fullName.fsName) : ''; } catch (e) { fullPath = ''; }
  var profile = '';
  try { profile = String(doc.colorProfileName || ''); } catch (e) { profile = ''; }
  var bits = String(doc.bitsPerChannel);
  return {
    id: doc.id,
    name: String(doc.name),
    full_path: fullPath,
    width_px: Math.round(doc.width.as('px')),
    height_px: Math.round(doc.height.as('px')),
    resolution_ppi: doc.resolution,
    bits_per_channel: bits,
    mode: String(doc.mode),
    color_profile: profile
  };
}

function __ps_openOrMatchDocument(opts) {
  var targetPath = opts.targetPath;
  var f = new File(targetPath);
  if (!f.exists) {
    throw new Error('MISSING_SOURCE_FILE: ' + targetPath);
  }
  var normTarget = __ps_normPath(targetPath);
  var matched = null;
  var openedFresh = false;
  for (var i = 0; i < app.documents.length; i++) {
    var d = app.documents[i];
    try {
      if (d.fullName && __ps_normPath(d.fullName.fsName) === normTarget) {
        matched = d;
        break;
      }
    } catch (e) {}
  }
  if (!matched) {
    matched = app.open(f);
    openedFresh = true;
  } else {
    app.activeDocument = matched;
  }
  if (opts.expectedDocumentId !== null && typeof opts.expectedDocumentId !== 'undefined') {
    if (matched.id !== opts.expectedDocumentId) {
      throw new Error('DOCUMENT_IDENTITY_MISMATCH: expected id ' + opts.expectedDocumentId + ', got ' + matched.id);
    }
  }
  if (opts.expectedDocumentName) {
    if (String(matched.name) !== String(opts.expectedDocumentName)) {
      throw new Error('DOCUMENT_NAME_MISMATCH: expected ' + opts.expectedDocumentName + ', got ' + matched.name);
    }
  }
  var dPath = '';
  try { dPath = matched.fullName ? __ps_normPath(matched.fullName.fsName) : ''; } catch (e) {}
  if (dPath && dPath !== normTarget) {
    throw new Error('DOCUMENT_PATH_MISMATCH: expected ' + normTarget + ', got ' + dPath);
  }
  return { doc: matched, openedFresh: openedFresh };
}

function __ps_findLayerRecursive(container, targetName) {
  for (var i = 0; i < container.layers.length; i++) {
    var lyr = container.layers[i];
    if (String(lyr.name) === targetName) return lyr;
    if (lyr.typename === 'LayerSet') {
      var found = __ps_findLayerRecursive(lyr, targetName);
      if (found) return found;
    }
  }
  return null;
}

function __ps_selectLayerByName(doc, name) {
  var lyr = __ps_findLayerRecursive(doc, name);
  if (!lyr) throw new Error('LAYER_NOT_FOUND: ' + name);
  doc.activeLayer = lyr;
  return lyr;
}

function __ps_collectLayerSummary(container, depth, out) {
  if (!out) out = [];
  if (depth > 8) return out;
  for (var i = 0; i < container.layers.length; i++) {
    var lyr = container.layers[i];
    var isSet = (lyr.typename === 'LayerSet');
    var kindStr = isSet ? 'LayerSet' : String(lyr.kind);
    var grouped = false;
    try { grouped = Boolean(lyr.grouped); } catch (e) {}
    var b = lyr.bounds;
    out.push({
      id: lyr.id,
      name: String(lyr.name),
      kind: kindStr,
      visible: Boolean(lyr.visible),
      opacity: Number(lyr.opacity),
      blend_mode: String(lyr.blendMode),
      grouped: grouped,
      depth: depth,
      has_user_mask: __ps_hasUserMask(lyr),
      bounds_px: [
        Math.round(b[0].as('px')),
        Math.round(b[1].as('px')),
        Math.round(b[2].as('px')),
        Math.round(b[3].as('px'))
      ]
    });
    if (isSet) __ps_collectLayerSummary(lyr, depth + 1, out);
  }
  return out;
}

function __ps_getLayerDescriptor(layer) {
  var ref = new ActionReference();
  ref.putIdentifier(__c2t('Lyr '), layer.id);
  return executeActionGet(ref);
}

function __ps_hasUserMask(layer) {
  try {
    var d = __ps_getLayerDescriptor(layer);
    return d.hasKey(__s2t('hasUserMask')) ? d.getBoolean(__s2t('hasUserMask')) : false;
  } catch (e) {
    return false;
  }
}

function __ps_readNumberList(listObj) {
  var arr = [];
  for (var i = 0; i < listObj.count; i++) {
    var t = listObj.getType(i);
    if (t === DescValueType.DOUBLETYPE) arr.push(Number(listObj.getDouble(i).toFixed(3)));
    else if (t === DescValueType.UNITDOUBLE) arr.push(Number(listObj.getUnitDoubleValue(i).toFixed(3)));
    else if (t === DescValueType.INTEGERTYPE) arr.push(listObj.getInteger(i));
  }
  return arr;
}

function __ps_inspectSmartObjectMeta(layer) {
  var d = __ps_getLayerDescriptor(layer);
  var b = layer.bounds;
  var meta = {
    layer_id: layer.id,
    name: String(layer.name),
    kind: layer.typename === 'LayerSet' ? 'LayerSet' : String(layer.kind),
    visible: Boolean(layer.visible),
    has_user_mask: d.hasKey(__s2t('hasUserMask')) ? d.getBoolean(__s2t('hasUserMask')) : false,
    has_vector_mask: d.hasKey(__s2t('hasVectorMask')) ? d.getBoolean(__s2t('hasVectorMask')) : false,
    has_layer_effects: d.hasKey(__s2t('layerEffects')),
    has_bevel_emboss: false,
    bounds_px: [
      Math.round(b[0].as('px')),
      Math.round(b[1].as('px')),
      Math.round(b[2].as('px')),
      Math.round(b[3].as('px'))
    ],
    smart_object: null,
    smart_object_more: null
  };
  if (meta.has_layer_effects) {
    try {
      var lefx = d.getObjectValue(__s2t('layerEffects'));
      meta.has_bevel_emboss = lefx.hasKey(__s2t('bevelEmboss')) || lefx.hasKey(__c2t('ebbl'));
    } catch (e) {}
  }
  if (d.hasKey(__s2t('smartObject'))) {
    var so = d.getObjectValue(__s2t('smartObject'));
    meta.smart_object = {
      placed: so.hasKey(__s2t('placed')) ? app.typeIDToStringID(so.getEnumerationValue(__s2t('placed'))) : null,
      linked: so.hasKey(__s2t('link'))
    };
  }
  if (d.hasKey(__s2t('smartObjectMore'))) {
    var som = d.getObjectValue(__s2t('smartObjectMore'));
    var somOut = {
      size: null,
      transform: null,
      non_affine_transform: null,
      warp: null
    };
    if (som.hasKey(__s2t('size'))) {
      var sz = som.getObjectValue(__s2t('size'));
      somOut.size = {
        width: sz.hasKey(__s2t('width')) ? sz.getDouble(__s2t('width')) : null,
        height: sz.hasKey(__s2t('height')) ? sz.getDouble(__s2t('height')) : null
      };
    }
    if (som.hasKey(__s2t('transform'))) {
      somOut.transform = __ps_readNumberList(som.getList(__s2t('transform')));
    }
    if (som.hasKey(__s2t('nonAffineTransform'))) {
      somOut.non_affine_transform = __ps_readNumberList(som.getList(__s2t('nonAffineTransform')));
    }
    if (som.hasKey(__s2t('warp'))) {
      var w = som.getObjectValue(__s2t('warp'));
      var wOut = {
        warp_style: w.hasKey(__s2t('warpStyle')) ? app.typeIDToStringID(w.getEnumerationValue(__s2t('warpStyle'))) : null,
        warp_value: w.hasKey(__s2t('warpValue')) ? w.getDouble(__s2t('warpValue')) : null,
        warp_perspective: w.hasKey(__s2t('warpPerspective')) ? w.getDouble(__s2t('warpPerspective')) : null,
        u_order: w.hasKey(__s2t('uOrder')) ? w.getInteger(__s2t('uOrder')) : null,
        v_order: w.hasKey(__s2t('vOrder')) ? w.getInteger(__s2t('vOrder')) : null,
        mesh_point_count: 0,
        mesh_points: []
      };
      if (w.hasKey(__s2t('customEnvelopeWarp'))) {
        var env = w.getObjectValue(__s2t('customEnvelopeWarp'));
        if (env.hasKey(__s2t('meshPoints'))) {
          var mp = env.getList(__s2t('meshPoints'));
          wOut.mesh_point_count = mp.count;
          for (var i = 0; i < mp.count && i < 64; i++) {
            var pt = mp.getObjectValue(i);
            wOut.mesh_points.push([
              Number(pt.getUnitDoubleValue(__c2t('Hrzn')).toFixed(3)),
              Number(pt.getUnitDoubleValue(__c2t('Vrtc')).toFixed(3))
            ]);
          }
        }
      }
      somOut.warp = wOut;
    }
    meta.smart_object_more = somOut;
  }
  return meta;
}

function __ps_saveAsPsd(doc, outPath, sourceGuardPath) {
  if (sourceGuardPath) __ps_assertDistinctPath(sourceGuardPath, outPath, 'Save-As PSD cannot overwrite source');
  var openPath = '';
  try { openPath = doc.fullName ? String(doc.fullName.fsName) : ''; } catch (e) {}
  if (openPath) __ps_assertDistinctPath(openPath, outPath, 'Save-As PSD cannot overwrite open doc');
  if (new File(outPath).exists) throw new Error('Output file already exists: ' + outPath);
  var outFile = __ps_ensureParentDir(outPath);
  var opt = new PhotoshopSaveOptions();
  opt.layers = true;
  opt.embedColorProfile = true;
  opt.maximizeCompatibility = true;
  opt.alphaChannels = true;
  opt.spotColors = true;
  doc.saveAs(outFile, opt, true, Extension.LOWERCASE);
  return String(outFile.fsName);
}

function __ps_exportPreview(doc, outPath, format, quality, maxDimPx, sourceGuardPath) {
  if (sourceGuardPath) __ps_assertDistinctPath(sourceGuardPath, outPath, 'Preview export cannot overwrite source');
  var outFile = __ps_ensureParentDir(outPath);
  var png = String(format).toUpperCase() === 'PNG';
  if (png ? !/[.]png$/i.test(outPath) : !/[.]jpe?g$/i.test(outPath)) {
    throw new Error('Preview extension does not match format: ' + outPath);
  }
  if (outFile.exists) throw new Error('Preview already exists: ' + outPath);
  var dup = doc.duplicate('__preview_tmp_' + (new Date().getTime()), true);
  try {
    try { dup.flatten(); } catch (e) {}
    if (dup.bitsPerChannel !== BitsPerChannelType.EIGHT) {
      dup.bitsPerChannel = BitsPerChannelType.EIGHT;
    }
    var w = dup.width.as('px');
    var h = dup.height.as('px');
    if (maxDimPx && (w > maxDimPx || h > maxDimPx)) {
      if (w >= h) {
        dup.resizeImage(UnitValue(maxDimPx, 'px'), null, null, ResampleMethod.BICUBICSHARPER);
      } else {
        dup.resizeImage(null, UnitValue(maxDimPx, 'px'), null, ResampleMethod.BICUBICSHARPER);
      }
    }
    if (png) {
      var pngOpt = new PNGSaveOptions();
      pngOpt.compression = 6;
      pngOpt.interlaced = false;
      dup.saveAs(outFile, pngOpt, true, Extension.LOWERCASE);
    } else {
      var jpgOpt = new JPEGSaveOptions();
      jpgOpt.quality = quality || 10;
      jpgOpt.embedColorProfile = true;
      jpgOpt.formatOptions = FormatOptions.STANDARDBASELINE;
      dup.saveAs(outFile, jpgOpt, true, Extension.LOWERCASE);
    }
  } finally {
    dup.close(SaveOptions.DONOTSAVECHANGES);
  }
  if (!outFile.exists) throw new Error('Photoshop did not create preview: ' + outPath);
  return String(outFile.fsName);
}

function __ps_makeRoiSelectionPx(doc, boxPx, shape, featherPx) {
  var x1 = boxPx[0], y1 = boxPx[1], x2 = boxPx[2], y2 = boxPx[3];
  if (shape === 'ellipse') {
    var setDesc = new ActionDescriptor();
    var targetRef = new ActionReference();
    targetRef.putProperty(__c2t('Chnl'), __c2t('fsel'));
    setDesc.putReference(__c2t('null'), targetRef);
    var rectDesc = new ActionDescriptor();
    rectDesc.putUnitDouble(__c2t('Top '), __c2t('#Pxl'), y1);
    rectDesc.putUnitDouble(__c2t('Left'), __c2t('#Pxl'), x1);
    rectDesc.putUnitDouble(__c2t('Btom'), __c2t('#Pxl'), y2);
    rectDesc.putUnitDouble(__c2t('Rght'), __c2t('#Pxl'), x2);
    setDesc.putObject(__c2t('T   '), __c2t('Elps'), rectDesc);
    setDesc.putBoolean(__c2t('AntA'), true);
    executeAction(__c2t('setd'), setDesc, DialogModes.NO);
  } else {
    doc.selection.select([[x1, y1], [x2, y1], [x2, y2], [x1, y2]], SelectionType.REPLACE, 0, true);
  }
  if (featherPx && featherPx > 0) {
    doc.selection.feather(featherPx);
  }
}

function __ps_createCurvesAdjustmentLayer(doc, name, curvePoints) {
  var makeDesc = new ActionDescriptor();
  var adjRef = new ActionReference();
  adjRef.putClass(__c2t('AdjL'));
  makeDesc.putReference(__c2t('null'), adjRef);

  var adjData = new ActionDescriptor();
  adjData.putString(__c2t('Nm  '), String(name));

  var crvsType = new ActionDescriptor();
  var adjsList = new ActionList();
  var curveA = new ActionDescriptor();
  var chnlRef = new ActionReference();
  chnlRef.putEnumerated(__c2t('Chnl'), __c2t('Chnl'), __c2t('Cmps'));
  curveA.putReference(__c2t('Chnl'), chnlRef);

  var ptsList = new ActionList();
  for (var i = 0; i < curvePoints.length; i++) {
    var ptDesc = new ActionDescriptor();
    ptDesc.putDouble(__c2t('Hrzn'), curvePoints[i][0]);
    ptDesc.putDouble(__c2t('Vrtc'), curvePoints[i][1]);
    ptsList.putObject(__c2t('Pnt '), ptDesc);
  }
  curveA.putList(__c2t('Crv '), ptsList);
  adjsList.putObject(__c2t('CrvA'), curveA);
  crvsType.putList(__c2t('Adjs'), adjsList);
  adjData.putObject(__c2t('Type'), __c2t('Crvs'), crvsType);
  makeDesc.putObject(__c2t('Usng'), __c2t('AdjL'), adjData);

  executeAction(__c2t('Mk  '), makeDesc, DialogModes.NO);
  var created = doc.activeLayer;
  created.name = String(name);
  return created;
}

function __ps_clipToLayerBelow(layer) {
  try {
    layer.grouped = true;
  } catch (e) {
    var grpDesc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putEnumerated(__c2t('Lyr '), __c2t('Ordn'), __c2t('Trgt'));
    grpDesc.putReference(__c2t('null'), ref);
    executeAction(__c2t('GrpL'), grpDesc, DialogModes.NO);
  }
}

function __ps_strokeNormalizedBrush(doc, layer, normPoints, wPx, hPx, diameterPx, hardnessPct, rgbTriple) {
  doc.activeLayer = layer;
  var prevFg = app.foregroundColor;
  var sc = new SolidColor();
  sc.rgb.red = rgbTriple[0];
  sc.rgb.green = rgbTriple[1];
  sc.rgb.blue = rgbTriple[2];
  app.foregroundColor = sc;

  var toolDesc = new ActionDescriptor();
  var toolRef = new ActionReference();
  toolRef.putClass(__s2t('paintbrushTool'));
  toolDesc.putReference(__c2t('null'), toolRef);
  executeAction(__c2t('slct'), toolDesc, DialogModes.NO);

  // Configure round soft computed brush diameter & hardness
  var setBrush = new ActionDescriptor();
  var brRef = new ActionReference();
  brRef.putEnumerated(__c2t('Brsh'), __c2t('Ordn'), __c2t('Trgt'));
  setBrush.putReference(__c2t('null'), brRef);
  var brData = new ActionDescriptor();
  brData.putUnitDouble(__c2t('Dmtr'), __c2t('#Pxl'), diameterPx);
  brData.putUnitDouble(__c2t('Hrdn'), __c2t('#Prc'), hardnessPct);
  brData.putUnitDouble(__c2t('Angl'), __c2t('#Ang'), 0);
  brData.putUnitDouble(__c2t('Rndn'), __c2t('#Prc'), 100);
  brData.putUnitDouble(__c2t('Spcn'), __c2t('#Prc'), 25);
  setBrush.putObject(__c2t('T   '), __c2t('computedBrush'), brData);
  executeAction(__c2t('setd'), setBrush, DialogModes.NO);

  var ptInfos = [];
  for (var i = 0; i < normPoints.length; i++) {
    var px = normPoints[i][0] * wPx;
    var py = normPoints[i][1] * hPx;
    var p = new PathPointInfo();
    p.kind = PointKind.CORNERPOINT;
    p.anchor = [px, py];
    p.leftDirection = [px, py];
    p.rightDirection = [px, py];
    ptInfos.push(p);
  }
  var sub = new SubPathInfo();
  sub.closed = false;
  sub.operation = ShapeOperation.SHAPEXOR;
  sub.entireSubPath = ptInfos;

  var pathName = '__tmp_brush_' + (new Date().getTime());
  var pathItem = doc.pathItems.add(pathName, [sub]);
  try {
    pathItem.strokePath(ToolType.BRUSH, true);
  } finally {
    try { pathItem.remove(); } catch (e) {}
    try { app.foregroundColor = prevFg; } catch (e) {}
  }
}
`;

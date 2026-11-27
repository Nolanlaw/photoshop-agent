#target photoshop
// Copy this fixed recipe into the production run's photoshop/ folder.
(function () {
    var folder = new File($.fileName).parent, run = folder.parent;
    var priorDialogs = app.displayDialogs, d = null, step = "attach";
    var s = stringIDToTypeID, c = charIDToTypeID;
    var result = [];
    function assert(ok, why) { if (!ok) throw new Error(why); }
    function here(name) { return new File(folder.fsName + "/" + name); }
    function source(name) {
        var f = new File(run.fsName + "/" + name);
        assert(f.exists, "Missing source " + f.fsName);
        return f;
    }
    function px(n) { return UnitValue(n, "px"); }
    function rgb(r,g,b) {
        var color = new SolidColor();
        color.rgb.red = r; color.rgb.green = g; color.rgb.blue = b;
        return color;
    }
    function box(x1,y1,x2,y2) { return [[x1,y1],[x2,y1],[x2,y2],[x1,y2]]; }
    function art(name, set) {
        var layer = (set || d).artLayers.add(); layer.name = name; d.activeLayer = layer;
        return layer;
    }
    function fill(layer, region, color) {
        d.activeLayer = layer;
        d.selection.select(region);
        d.selection.fill(color);
        d.selection.deselect();
    }
    function font(chinese) {
        var candidates = chinese ? ["MicrosoftYaHei-Bold","MicrosoftYaHei","SimHei"] : ["Arial-BoldMT","ArialMT"];
        for (var i=0; i<candidates.length; i++) {
            try { if (app.fonts.getByName(candidates[i])) return candidates[i]; } catch (_) {}
        }
        for (var j=0;j<app.fonts.length;j++) {
            if (chinese && /yahei|simhei/i.test(app.fonts[j].postScriptName)) return app.fonts[j].postScriptName;
        }
        throw new Error("No installed font for " + candidates[0]);
    }
    function text(name, value, x, y, size, color, set, cjk) {
        var l = art(name, set); l.kind = LayerKind.TEXT;
        var t = l.textItem;
        t.font = font(cjk); t.size = UnitValue(size, "pt");
        t.position = [px(x),px(y)]; t.color = color; t.contents = value;
        return l;
    }
    function document(w,h,depth,name) {
        d = app.documents.add(px(w),px(h),72,name,NewDocumentMode.RGB,DocumentFill.TRANSPARENT,1,depth,"sRGB IEC61966-2.1");
        return d;
    }
    function place(file, name, replace) {
        var a = new ActionDescriptor();
        a.putPath(c("null"), file);
        if (!replace) {
            a.putEnumerated(c("FTcs"), c("QCSt"), c("Qcsa"));
            var offset = new ActionDescriptor();
            offset.putUnitDouble(c("Hrzn"), c("#Pxl"), 0);
            offset.putUnitDouble(c("Vrtc"), c("#Pxl"), 0);
            a.putObject(c("Ofst"), c("Ofst"), offset);
        }
        executeAction(replace ? s("placedLayerReplaceContents") : c("Plc "), a, DialogModes.NO);
        var l=d.activeLayer; l.name=name;
        assert(l.kind === LayerKind.SMARTOBJECT, "Expected embedded smart object");
        return l;
    }
    function bounds(l) {
        var b=l.bounds;return [b[0].as("px"),b[1].as("px"),b[2].as("px"),b[3].as("px")];
    }
    function fit(l, x, y, w, h, cover, focus) {
        var b=bounds(l), iw=b[2]-b[0], ih=b[3]-b[1];
        assert(iw>0 && ih>0, "Empty placement");
        var f=(cover?Math.max:Math.min)(w/iw,h/ih)*100;
        if (Math.abs(f-100)>.05) l.resize(f,f,AnchorPosition.MIDDLECENTER);
        b=bounds(l);iw=b[2]-b[0];ih=b[3]-b[1];
        var left=x+(w-iw)*(focus===undefined?.5:focus);
        l.translate(px(left-b[0]),px(y+(h-ih)*.5-b[1]));
    }
    function mask() {
        var a=new ActionDescriptor(), ref=new ActionReference();
        a.putClass(s("new"),s("channel"));
        ref.putEnumerated(s("channel"),s("channel"),s("mask"));
        a.putReference(s("at"),ref);
        a.putEnumerated(s("using"),s("userMaskEnabled"),s("revealSelection"));
        executeAction(s("make"),a,DialogModes.NO);
        d.selection.deselect();
    }
    function hasMask(layer) {
        d.activeLayer=layer;
        var ref=new ActionReference();
        ref.putEnumerated(s("layer"),s("ordinal"),s("targetEnum"));
        var a=executeActionGet(ref),key=s("hasUserMask");
        return a.hasKey(key) && a.getBoolean(key);
    }
    function curve(name, points) {
        var outer=new ActionDescriptor(), target=new ActionReference();
        target.putClass(c("AdjL")); outer.putReference(c("null"),target);
        var usage=new ActionDescriptor(), adj=new ActionDescriptor(), channel=new ActionDescriptor(), channelRef=new ActionReference();
        channelRef.putEnumerated(c("Chnl"),c("Chnl"),c("Cmps")); channel.putReference(c("Chnl"),channelRef);
        var pairs=new ActionList();
        for(var i=0;i<points.length;i++) {
            var p=new ActionDescriptor();p.putDouble(c("Hrzn"),points[i][0]);p.putDouble(c("Vrtc"),points[i][1]);pairs.putObject(c("Pnt "),p);
        }
        channel.putList(c("Crv "),pairs);
        var channels=new ActionList();channels.putObject(c("CrvA"),channel);
        adj.putList(c("Adjs"),channels);
        usage.putObject(c("Type"),c("Crvs"),adj); outer.putObject(c("Usng"),c("AdjL"),usage);
        executeAction(c("Mk  "),outer,DialogModes.NO);
        d.activeLayer.name=name;
        assert(d.activeLayer.kind===LayerKind.CURVES, "Curves is not an adjustment layer");
        d.selection.deselect(); return d.activeLayer;
    }
    function close() { if(d) { d.close(SaveOptions.DONOTSAVECHANGES);d=null; } }
    function psd(name) {
        var f=here(name+".psd"); assert(!f.exists,"Refuse to overwrite "+f.fsName);
        var a=new PhotoshopSaveOptions();a.layers=true;a.embedColorProfile=true;a.maximizeCompatibility=true;
        d.saveAs(f,a,false,Extension.LOWERCASE); return f;
    }
    function png(name) {
        var f=here(name+".png");assert(!f.exists,"Refuse to overwrite "+f.fsName);
        var opt=new PNGSaveOptions();opt.interlaced=false;
        d.saveAs(f,opt,true,Extension.LOWERCASE);
    }
    function jpeg(name) {
        var f=here(name+".jpg");assert(!f.exists,"Refuse to overwrite "+f.fsName);
        var opt=new JPEGSaveOptions();opt.embedColorProfile=true;opt.quality=11;
        var old=d;
        try {
            d=old.duplicate();d.flatten();d.bitsPerChannel=BitsPerChannelType.EIGHT;
            d.saveAs(f,opt,true,Extension.LOWERCASE);
        } finally { if (d!==old) close(); d=old; }
    }
    function open(f) { d=app.open(f); return d; }
    function overview(name,w,h,input,alt,headline) {
        document(w,h,BitsPerChannelType.SIXTEEN,name);
        var depth = d.bitsPerChannel;
        var margin = w<h?40:48;
        var photo = place(input,"Photo / embedded",false);
        var zone = w<h?[margin,143,w-2*margin,746]:[margin,111,w-2*margin,505];
        if(alt) { d.activeLayer=photo;photo=place(alt,"Photo / embedded",true); }
        fit(photo,zone[0],zone[1],zone[2],zone[3],true,alt?.17:.47);
        d.activeLayer=photo;
        d.selection.select(box(zone[0],zone[1],zone[0]+zone[2],zone[1]+zone[3]));mask();
        var look=curve("Tonal separation / Curves",[[0,0],[64,61],[151,154],[230,232],[255,255]]);
        look.opacity=45;
        var base=art("Background / slate");
        base.move(photo,ElementPlacement.PLACEAFTER);
        fill(base,box(0,0,w,h),rgb(18,28,34));
        var ui=d.layerSets.add();ui.name="Editable typography";
        var ink=rgb(245,242,231),accent=rgb(240,210,150);
        fill(art("Copper rule",ui),box(margin,36,margin+34,39),accent);
        text("Index",alt?"FIELD NOTES  /  02":"FIELD NOTES  /  01",margin+50,44,14,accent,ui,false);
        var title=headline || (alt?"\u8D5B\u9053\u4E00\u77AC":"\u6797\u95F4\u6625\u8272");
        var main=text("Main title",title,margin,w<h?108:90,w<h?51:38,ink,ui,true);
        var footer=alt?"MOTION STUDY  /  CAMERA RAW":"WALK IN SPRING  /  CAMERA RAW";
        text("Footer",footer,margin,w<h?951:673,15,accent,ui,false);
        if(w<h) {
            text("Vertical note","\u56FE\u50CF\u62CD\u6444\u624B\u8BB0",margin,1027,30,ink,ui,true);
            text("Vertical mood",alt?"\u901F\u5EA6\u4E0E\u7EBF\u6761":"\u5149\u3001\u6811\u5F71\u548C\u82B1\u8FB9",margin,1084,25,ink,ui,true);
        }
        var file=psd(name);close();open(file);
        var p=d.artLayers.getByName("Photo / embedded"), grade=d.artLayers.getByName("Tonal separation / Curves");
        var t=d.layerSets.getByName("Editable typography").artLayers.getByName("Main title").textItem;
        var observed=[d.width.as("px"),d.height.as("px"),String(d.bitsPerChannel),d.colorProfileName,
                      p.kind,hasMask(p),grade.kind,t.contents,t.font];
        assert(Math.round(observed[0])===w && Math.round(observed[1])===h &&
            observed[2]===String(depth) && /sRGB/i.test(observed[3]) &&
            String(observed[4])===String(LayerKind.SMARTOBJECT) && observed[5] &&
            String(observed[6])===String(LayerKind.CURVES) && t.contents===title,
            "Template failed native reopen: "+observed.join("|"));
        result.push([name,w,h,d.colorProfileName,d.bitsPerChannel,t.font,t.contents,"smart+mask+curves"].join("|"));
        png(name);jpeg(name);close();
    }
    function revise() {
        open(here("field-notes-horizontal.psd"));
        var typography=d.layerSets.getByName("Editable typography");
        var title=typography.artLayers.getByName("Main title"), sourceLayer=d.artLayers.getByName("Photo / embedded");
        var sourceBounds=bounds(sourceLayer).join(","), cjk=title.textItem.font;
        var before=typography.artLayers.getByName("Footer").textItem.contents;
        title.textItem.contents="\u6625\u65E5\u6563\u6B65";
        var file=psd("field-notes-horizontal-v2");close();open(file);
        typography=d.layerSets.getByName("Editable typography");
        var main=typography.artLayers.getByName("Main title").textItem, image=d.artLayers.getByName("Photo / embedded");
        assert(main.contents==="\u6625\u65E5\u6563\u6B65" && main.font===cjk &&
            typography.artLayers.getByName("Footer").textItem.contents===before &&
            bounds(image).join(",")===sourceBounds && hasMask(image),"Revision affected the wrong elements");
        png("field-notes-horizontal-v2"); jpeg("field-notes-horizontal-v2");
        result.push(["revision",main.contents,image.name,sourceBounds,before].join("|"));close();
    }
    function portrait() {
        var input=source("inputs/nasa-astronaut.png");
        document(512,512,BitsPerChannelType.EIGHT,"Portrait study");
        var original=place(input,"Original / embedded",false); fit(original,0,0,512,512,false);
        png("portrait-before");
        var cut=original.duplicate();cut.name="Portrait subject / editable mask"; d.activeLayer=cut;
        var method="autoCutout";
        try {
            var desc=new ActionDescriptor();desc.putBoolean(s("sampleAllLayers"),false);
            executeAction(s("autoCutout"),desc,DialogModes.NO);
            var b=d.selection.bounds;
            assert(b[2].as("px")-b[0].as("px")>240,"Empty subject selection");
        } catch (_) {
            // Identified manual outline for this public fixture only; not a generic person mask.
            method="fixture outline";
            d.selection.select([[151,65],[171,27],[221,12],[267,24],[299,46],[304,88],
                [291,126],[274,147],[279,177],[329,204],[355,275],[368,310],[415,309],
                [465,338],[499,391],[512,512],[0,512],[15,356],[28,304],[57,264],[112,209],
                [126,170],[169,153],[176,142],[158,116]],SelectionType.REPLACE,1.4,true);
        }
        mask();
        var back=art("Composite background");
        back.move(cut,ElementPlacement.PLACEAFTER);
        fill(back,box(0,0,512,512),rgb(41,53,65));
        original.visible=false;
        d.activeLayer=cut;d.selection.select(box(177,66,282,172),SelectionType.REPLACE,18,true);
        var local=curve("Face only / feathered luminosity",[[0,0],[61,65],[132,142],[219,223],[255,255]]);
        if(!hasMask(local)) { d.selection.select(box(177,66,282,172),SelectionType.REPLACE,18,true);mask(); }
        local.opacity=35;
        assert(hasMask(local)&&hasMask(cut),"Masks were not preserved as channels");
        var f=psd("portrait-composite");close();open(f);
        cut=d.artLayers.getByName("Portrait subject / editable mask");
        local=d.artLayers.getByName("Face only / feathered luminosity");
        assert(hasMask(cut)&&hasMask(local)&&local.kind===LayerKind.CURVES&&
            !d.artLayers.getByName("Original / embedded").visible,"Portrait contract failed on reopen");
        png("portrait-composite");
        var initial=local.opacity; local.opacity=18;
        var revised=psd("portrait-composite-v2");close();open(revised);
        local=d.artLayers.getByName("Face only / feathered luminosity");
        assert(Math.round(local.opacity)===18&&hasMask(local)&&
            hasMask(d.artLayers.getByName("Portrait subject / editable mask")),"Portrait retouch did not persist");
        png("portrait-composite-v2");
        result.push(["portrait",method,initial,local.opacity,local.kind,hasMask(local)].join("|"));close();
    }
    try {
        assert(/^26\.8(?:\.|$)/.test(app.version),"Unexpected host "+app.version);
        assert(app.documents.length===0,"Close unrelated documents before running this sample");
        app.displayDialogs=DialogModes.NO;
        var nature=source("lightroom/nature-16/B1-nikon.tif"), race=source("lightroom/motion-16/A1-canon.tif");
        var portraitRepair=here("portrait-only.flag").exists, verticalRepair=here("vertical-spring-only.flag").exists;
        if (verticalRepair) {
            step="spring portrait cover";overview("field-notes-spring-vertical",720,1280,nature,null,"\u6797\u95F4\u6625\u8272");
        } else if (!portraitRepair) {
            step="horizontal";overview("field-notes-horizontal",1280,720,nature,null);
            step="revision";revise();
            step="vertical replacement";overview("field-notes-vertical-replacement",720,1280,nature,race);
            step="spring portrait cover";overview("field-notes-spring-vertical",720,1280,nature,null,"\u6797\u95F4\u6625\u8272");
        }
        if (!verticalRepair) { step="portrait";portrait(); }
        result.unshift("passed|"+app.version);
    } catch(error) {
        result.unshift("failed|"+step+"|"+error+"|line "+error.line);
    } finally {
        close();app.displayDialogs=priorDialogs;
        var receipt=here(verticalRepair ? "vertical-spring-receipt.txt" : (portraitRepair ? "portrait-receipt.txt" : "native-receipt.txt"));receipt.encoding="UTF-8";
        if(receipt.open("w")) { receipt.write(result.join("\n")+"\n");receipt.close(); }
    }
})();

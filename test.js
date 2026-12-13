// Pruebas unitarias y de integración sin dependencias externas (Node 18+).
// Ejecutar: node --test test.js   (o npm test)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const scriptSrc = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function parseXml(xml) {
  const unesc = s => s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const s = xml.replace(/<\?xml[\s\S]*?\?>/, '').trim();
  let i = 0;
  function mkEl(nodeName) {
    const attrs = [];
    const el = {
      nodeName,
      attributes: attrs,
      children: [],
      textContent: '',
      getAttribute(n) { const a = attrs.find(x => x.name === n); return a ? a.value : null; },
      hasAttribute(n) { return attrs.some(x => x.name === n); },
      getElementsByTagName(tag) {
        const out = [];
        const walk = node => { for (const c of node.children) { if (c.nodeName === tag) out.push(c); walk(c); } };
        walk(el);
        return out;
      },
    };
    return el;
  }
  function parseNode() {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] !== '<') throw new Error('Expected < at ' + i);
    i++;
    const nameMatch = s.slice(i).match(/^([^\s/>]+)/);
    const el = mkEl(nameMatch[1]);
    i += nameMatch[1].length;
    while (i < s.length) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (s.startsWith('/>', i)) { i += 2; return el; }
      if (s[i] === '>') { i++; break; }
      const am = s.slice(i).match(/^([^\s=]+)="([^"]*)"/);
      if (!am) throw new Error('Bad attr at ' + s.slice(i, i + 40));
      el.attributes.push({ name: am[1], value: unesc(am[2]) });
      i += am[0].length;
    }
    while (i < s.length) {
      if (s.startsWith('</', i)) {
        const end = s.indexOf('>', i);
        if (s.slice(i + 2, end).trim() !== el.nodeName) throw new Error('Mismatched tag');
        i = end + 1;
        return el;
      }
      if (s[i] === '<') el.children.push(parseNode());
      else {
        const next = s.indexOf('<', i);
        el.textContent += unesc(s.slice(i, next < 0 ? s.length : next));
        i = next < 0 ? s.length : next;
      }
    }
    throw new Error('Unclosed tag');
  }
  try {
    const root = parseNode();
    return { documentElement: root, getElementsByTagName: t => root.getElementsByTagName(t) };
  } catch {
    const err = mkEl('parsererror');
    return { documentElement: err, getElementsByTagName: t => (t === 'parsererror' ? [err] : []) };
  }
}

function serializeXml(node) {
  if (node.documentElement) node = node.documentElement;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const attrs = (node.attributes || []).map(a => ` ${a.name}="${esc(a.value)}"`).join('');
  if (!node.children?.length && !node.textContent) return `<${node.nodeName}${attrs} />`;
  const inner = (node.children || []).map(serializeXml).join('') + (node.textContent ? esc(node.textContent) : '');
  return `<${node.nodeName}${attrs}>${inner}</${node.nodeName}>`;
}

// Crea un entorno aislado con el script real de index.html para cada caso de prueba
function createApp() {
  const listeners = {};
  const byId = new Map();
  function mkEl(tag = 'div') {
    const classes = new Set();
    const children = [];
    let _innerHTML = '';
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      scrollTop: 0,
      style: {},
      dataset: {},
      children,
      get firstChild() { return children[0]; },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
      classList: {
        add: c => classes.add(c),
        remove: c => classes.delete(c),
        contains: c => classes.has(c),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      },
      appendChild(ch) { children.push(ch); return ch; },
      get innerHTML() { return _innerHTML; },
      set innerHTML(v) {
        _innerHTML = String(v);
        children.length = 0;
        if (_innerHTML.startsWith('<span></span>')) children.push(mkEl('span'));
        const re = /<(input|select|textarea|button)\b([^>]*)>/gi;
        let m;
        while ((m = re.exec(_innerHTML))) {
          const attrs = m[2], idm = attrs.match(/\bid="([^"]+)"/);
          if (idm) {
            const inp = mkEl(m[1]);
            inp.id = idm[1];
            const vm = attrs.match(/\bvalue="([^"]*)"/);
            if (vm) inp.value = vm[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
            inp.checked = /\bchecked\b/.test(attrs);
            byId.set(inp.id, inp);
          }
        }
      },
      querySelectorAll(sel) {
        const out = [];
        const match = node => {
          if (sel === '.ctl.sel') return node.classList.contains('ctl') && node.classList.contains('sel');
          if (sel === 'div') return node.tagName === 'DIV';
          return false;
        };
        const walk = node => { for (const c of node.children) { if (match(c)) out.push(c); walk(c); } };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  }

  for (const id of ['page', 'props', 'fields', 'new', 'reportProps', 'save', 'open', 'undo', 'redo', 'snapToggle', 'zoomSel', 'alignBar', 'btnXml', 'btnPreview', 'dlg', 'dlgTitle', 'dlgBody', 'dlgCopy', 'dlgPrint', 'dlgClose']) {
    const e = mkEl(id === 'open' || id === 'snapToggle' ? 'input' : 'div');
    e.id = id;
    byId.set(id, e);
  }

  const alerts = [];
  const ctx = {
    console, Math, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error, JSON, WeakSet, Uint8Array, Date,
    TextEncoder, TextDecoder, btoa, atob, URL, Blob,
    DOMParser: class { parseFromString(x) { return parseXml(x); } },
    XMLSerializer: class { serializeToString(doc) { return serializeXml(doc); } },
    confirm: () => true,
    alert: msg => alerts.push(msg),
    addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
    removeEventListener: (ev, fn) => { listeners[ev] = (listeners[ev] || []).filter(f => f !== fn); },
    document: {
      activeElement: { tagName: 'BODY' },
      getElementById: id => byId.get(id) || null,
      createElement: tag => mkEl(tag),
      querySelectorAll: () => [],
    },
  };
  vm.createContext(ctx);
  vm.runInContext(scriptSrc, ctx);
  const run = code => vm.runInContext(`(() => { ${code} })()`, ctx);
  const emit = (ev, payload) => (listeners[ev] || []).forEach(fn => fn(payload));
  return { ctx, run, emit, alerts, byId };
}

describe('Serialización y fidelidad .repx', () => {
  it('conserva atributos de informe/control/celda, fuentes, Summary Running="Report", tabla vacía y Base64 corrupto', () => {
    const app = createApp();
    const res = app.run(`
      const richXml = \`<?xml version="1.0" encoding="utf-8"?>
<XtraReportsLayoutSerializer SerializerVersion="24.2.3.0" Ref="1" ControlType="DevExpress.XtraReports.UI.XtraReport, DevExpress.XtraReports.v24.2, Version=24.2.3.0, Culture=neutral, PublicKeyToken=b88d1754d700e49a" Name="Fidelidad" Margins="100, 100, 100, 100" PageWidth="1169" PageHeight="827" Version="24.2" DataSource="#Ref-0" ReportUnit="TenthsOfAMillimeter" Landscape="true" PaperKind="A4" Font="Segoe UI, 10pt">
  <Bands>
    <Item1 Ref="2" ControlType="TopMarginBand" Name="TopMargin" HeightF="100" />
    <Item2 Ref="3" ControlType="DetailBand" Name="Detail" HeightF="60">
      <Controls>
        <Item1 Ref="4" ControlType="XRTable" Name="t1" SizeF="200,40" LocationFloat="0, 0" Borders="Bottom" Font="Calibri, 10pt, style=Italic"><Rows><Item1 Ref="5" ControlType="XRTableRow" Name="t1_r1" Weight="1"><Cells><Item1 Ref="6" ControlType="XRTableCell" Name="t1_r1c1" Weight="200" Padding="5,5,1,1,100" BackColor="Beige" TextFormatString="{0:N2}" Text="Hola" /></Cells></Item1></Rows></Item1>
        <Item2 Ref="7" ControlType="XRTable" Name="tEmpty" SizeF="150,20" LocationFloat="210, 0" Borders="All" Font="Arial, 9.75pt"><Rows /></Item2>
      </Controls>
    </Item2>
    <Item3 Ref="8" ControlType="PageFooterBand" Name="PageFooter" HeightF="30">
      <Controls>
        <Item1 Ref="9" ControlType="XRLabel" Name="lblTot" SizeF="120,23" LocationFloat="0, 0" Font="Calibri, 11pt, style=Bold, Italic" TextAlignment="MiddleRight" Padding="4,4,2,2,100" ForeColor="Navy" BackColor="LightGray" TextFormatString="{0:C2}"><Summary Ref="10" Running="Report" IgnoreNullValues="true" /><ExpressionBindings><Item1 Ref="11" EventName="BeforePrint" PropertyName="Text" Expression="sumSum([Precio])" /></ExpressionBindings></Item1>
      </Controls>
    </Item3>
    <Item4 Ref="12" ControlType="BottomMarginBand" Name="BottomMargin" HeightF="100" />
  </Bands>
  <ComponentStorage>
    <Item1 Ref="0" ObjectType="DevExpress.DataAccess.Sql.SqlDataSource,DevExpress.DataAccess.v24.2" Name="badSql" Base64="!!!no_es_base64!!!" />
  </ComponentStorage>
</XtraReportsLayoutSerializer>\`;
      const { report: r } = fromRepx(richXml);
      const out = toRepx(r);
      const emptyTbl = r.bands.find(b => b.type === 'Detail').controls.find(c => c.name === 'tEmpty');
      return {
        rtSame: toRepx(fromRepx(out).report) === out,
        hasReportAttrs: /ReportUnit="TenthsOfAMillimeter" Landscape="true" PaperKind="A4" Font="Segoe UI, 10pt"/.test(out),
        hasSummaryReport: /<Summary Ref="\\d+" Running="Report" IgnoreNullValues="true" \\/>/.test(out),
        hasLabelStyle: /Font="Calibri, 11pt, style=Bold, Italic" TextAlignment="MiddleRight" Padding="4,4,2,2,100" ForeColor="Navy" BackColor="LightGray" TextFormatString="\\{0:C2\\}"/.test(out),
        hasTableCustomBorders: /Name="t1" SizeF="200,40" LocationFloat="0, 0" Font="Calibri, 10pt, style=Italic" Borders="Bottom"/.test(out),
        hasCellAttrs: /Padding="5,5,1,1,100" BackColor="Beige" TextFormatString="\\{0:N2\\}"/.test(out),
        emptyTblValid: emptyTbl.cols.every(Number.isFinite) && emptyTbl.cols.length === 1,
        badBase64Raw: !!r.ds?.raw,
      };
    `);
    assert.deepEqual({ ...res }, {
      rtSame: true, hasReportAttrs: true, hasSummaryReport: true, hasLabelStyle: true,
      hasTableCustomBorders: true, hasCellAttrs: true, emptyTblValid: true, badBase64Raw: true,
    });
  });

  it('conserva hijos de XRPanel y controles no editables (XRBarCode raw), asigna nombres únicos, escapa XSS y bandas con &', () => {
    const app = createApp();
    const res = app.run(`
      const rawXml = \`<?xml version="1.0" encoding="utf-8"?>
<XtraReportsLayoutSerializer SerializerVersion="24.2.3.0" Ref="1" ControlType="DevExpress.XtraReports.UI.XtraReport, DevExpress.XtraReports.v24.2, Version=24.2.3.0, Culture=neutral, PublicKeyToken=b88d1754d700e49a" Name="TestPanel" Margins="100, 100, 100, 100" PageWidth="850" PageHeight="1100" Version="24.2" Font="Arial, 9.75pt">
  <Bands>
    <Item1 Ref="2" ControlType="TopMarginBand" Name="TopMargin" HeightF="100" />
    <Item2 Ref="3" ControlType="DetailBand" Name="A&amp;B" HeightF="80">
      <Controls>
        <Item1 Ref="4" ControlType="XRPanel" Name="panel1" SizeF="220,60" LocationFloat="10, 10" Borders="All"><Controls><Item1 Ref="5" ControlType="XRLabel" Name="label1" SizeF="100,20" LocationFloat="5, 5" Font="Arial, 10pt" TextAlignment="TopLeft" Padding="2,2,0,0,100" Text="Dentro" /><Item2 Ref="6" ControlType="XRBarCode" Name="bc1" SizeF="50,20" LocationFloat="110, 5"><Symbology Ref="7" Name="Code128" /></Item2></Controls></Item1>
        <Item2 Ref="8" ControlType="XRPictureBox" Name="picturebox1" SizeF="50,50" LocationFloat="240, 10" Sizing="ZoomImage" ImageSource="img,&quot; onerror=&quot;alert(1)" />
      </Controls>
    </Item2>
    <Item3 Ref="9" ControlType="SubBand" Name="SubBand1" HeightF="20" />
    <Item4 Ref="10" ControlType="BottomMarginBand" Name="BottomMargin" HeightF="100" />
  </Bands>
</XtraReportsLayoutSerializer>\`;
      const r = fromRepx(rawXml);
      report = r.report; select(null);
      const band = report.bands.find(b => b.type === 'Detail');
      const panel = band.controls.find(c => c.type === 'XRPanel');
      const pic = band.controls.find(c => c.type === 'XRPictureBox');
      const added = addControl('XRLabel', band);
      const fakeEl = document.createElement('div'); fakeEl.innerHTML = '<span></span>';
      styleCtl(fakeEl, pic);
      const imgHtml = fakeEl.firstChild.innerHTML;
      select({ band, ctl: panel.controls[0] });
      const bandSelectHtml = document.getElementById('props').innerHTML;
      const outXml = toRepx(report);
      const refs = [...outXml.matchAll(/Ref="(\\d+)"/g)].map(m => +m[1]);
      return {
        skipped: r.skipped,
        childName: panel.controls[0].name,
        rawKept: panel.controls[1]?.type === 'raw' && panel.controls[1].controlType === 'XRBarCode',
        rawInXml: /ControlType="XRBarCode" Name="bc1"[^\\n]*<Symbology Ref="\\d+" Name="Code128" \\/>/.test(outXml),
        addedName: added.name,
        imgHtmlSafe: imgHtml.includes('&quot; onerror=&quot;alert(1)') && !imgHtml.includes('" onerror="'),
        bandSelectSelected: bandSelectHtml.includes('<option value="A&amp;B" selected>A&amp;B</option>'),
        rtOk: toRepx(fromRepx(outXml).report) === outXml,
        refsConsecutive: refs.every((n, idx) => n === idx + 1),
      };
    `);
    assert.deepEqual({ ...res }, {
      skipped: 1, childName: 'label1', rawKept: true, rawInXml: true, addedName: 'label2',
      imgHtmlSafe: true, bandSelectSelected: true, rtOk: true, refsConsecutive: true,
    });
    app.emit('keydown', { key: 'Delete' });
    assert.equal(app.run(`return report.bands.find(b => b.type === 'Detail').controls.find(c => c.type === 'XRPanel').controls.length;`), 1);
  });

  it('distingue XML malformado de archivos .repx antiguos en C#', () => {
    const app = createApp();
    assert.throws(() => app.run(`fromRepx('<XtraReportsLayoutSerializer><Bands></XtraReportsLayoutSerializer>');`), /XML no es válido/);
    assert.throws(() => app.run(`fromRepx('/// <XRTypeInfo>\\npublic class XtraReport1 {}');`), /código C#/);
  });

  it('serializa y reimporta XRPageInfo con formato personalizado', () => {
    const app = createApp();
    const res = app.run(`
      const pi = addControl('XRPageInfo', report.bands.find(b => b.type === 'PageFooter'));
      pi.pageInfo = 'DateTime';
      setAttr(pi, 'TextFormatString', 'Fecha: {0:dd/MM/yyyy}');
      const xml = toRepx(report);
      return {
        rtOk: toRepx(fromRepx(xml).report) === xml,
        match: /ControlType="XRPageInfo"[^\\n]*PageInfo="DateTime" TextFormatString="Fecha: \\{0:dd\\/MM\\/yyyy\\}"/.test(xml),
      };
    `);
    assert.deepEqual({ ...res }, { rtOk: true, match: true });
  });
});

describe('Grupos, sub-informes y fuentes de datos', () => {
  it('añade y quita GroupFooter dentro de DetailReportBand sin afectar report.bands', () => {
    const app = createApp();
    app.run(`
      const sub = addDetailReport(report.bands);
      const gh = addGroup(sub.bands);
      select({ band: gh });
      document.getElementById('g_footer').onchange({ target: { checked: true } });
    `);
    assert.equal(app.run(`return report.bands.find(b => b.type === 'DetailReport').bands.map(b => b.type).join(',');`), 'GroupHeader,Detail,GroupFooter');
    assert.equal(app.run(`return report.bands.some(b => b.type === 'GroupFooter');`), false);
    assert.equal(app.run(`const x = toRepx(report); return toRepx(fromRepx(x).report) === x;`), true);

    app.run(`document.getElementById('g_footer').onchange({ target: { checked: false } });`);
    assert.equal(app.run(`return report.bands.find(b => b.type === 'DetailReport').bands.map(b => b.type).join(',');`), 'GroupHeader,Detail');
    assert.equal(app.run(`return report.bands.some(b => b.type === 'BottomMargin');`), true);
  });

  it('propaga renameSource a los sub-informes y soporta sub-informes vacíos sin error', () => {
    const app = createApp();
    const res = app.run(`
      report.ds = { name: 'json1', json: '{"a":[{"x":1}]}', connectionName: '', schema: jsonSchema({a:[{x:1}]}), dataMember: 'a' };
      const sub = addDetailReport(report.bands);
      renameSource('json1', 'ventas');
      const renamed = sub.source;
      renameSource('ventas', null);
      const cleared = sub.source;
      const emptySub = mkBand('DetailReport', 0, { name: uniqueName('DetailReport'), level: 1, dataMember: '', source: '', bands: [] });
      report.bands.push(emptySub); select({ band: emptySub });
      const added = addControl('XRLabel', emptySub);
      insertField('=[Campo]');
      return { renamed, cleared, added };
    `);
    assert.deepEqual({ ...res }, { renamed: 'ventas', cleared: '', added: null });
  });

  it('extrae columnas SQL (CTEs, cadenas con comas/FROM, comentarios, corchetes) y @parámetros', () => {
    const app = createApp();
    const res = app.run(`
      return {
        cols: sqlColumns(\`-- SELECT falso
          WITH cte AS (SELECT a, b FROM t0)
          SELECT /* bloque */ c, 'hola, from mundo' AS Etiqueta, [Mi, Col], Alias = x + 1 -- , omitido
          FROM cte WHERE x = 'it''s @no'\`),
        params: [...new Set([...stripSql("SELECT * FROM T WHERE a = @p1 AND b = 'it''s @no' -- @c1\\n /* @c2 */ AND c = @p2", true).matchAll(/(?<![@\\w])@([A-Za-z_]\\w*)/g)].map(m => m[1]))],
      };
    `);
    assert.deepEqual(JSON.parse(JSON.stringify(res)), {
      cols: ['c', 'Etiqueta', 'Mi, Col', 'Alias'],
      params: ['p1', 'p2'],
    });
  });

  it('mantiene modo conexión JSON aunque se vacíe temporalmente ConnectionName', () => {
    const app = createApp();
    const stillConn = app.run(`
      const jds = { name: 'json1', json: '{}', connectionName: '', schema: jsonSchema({}), dataMember: '' };
      report.ds = jds; select(null);
      document.getElementById('ds_mode').onchange({ target: { value: 'conn' } });
      document.getElementById('ds_conn').oninput({ target: { value: '' } });
      return isJsonConn(jds) && jds.connectionName === '';
    `);
    assert.equal(stillConn, true);
  });
});

describe('Parámetros, márgenes, tablas y UX', () => {
  it('propaga el renombrado de parámetros, rechaza duplicados y limpia qparams al borrar', () => {
    const app = createApp();
    const res = app.run(`
      report.ds = { kind: 'sql', name: 'sql1', connection: 'C', mode: 'sql', sql: 'SELECT 1 WHERE a=@p1', table: '', queryName: 'Q', fields: [], dataMember: 'Q', qparams: [{ name: 'p1', param: 'p1' }] };
      report.params = [newParam('p1'), newParam('p2')];
      report.filter = '[A] = ?p1 AND [B] = ?p10';
      report.params[1].lookup = { source: 'sql1', dataMember: 'Q', valueMember: 'a', displayMember: 'a', filter: '[X] = ?p1' };
      const lbl = addControl('XRLabel', report.bands.find(b => b.type === 'Detail')); lbl.text = '=Concat(?p1, ?p10)';
      select(null);
      document.getElementById('pn_0').onchange({ target: { value: 'p2' } });
      const dupRejected = report.params[0].name === 'p1';
      document.getElementById('pn_0').onchange({ target: { value: 'nuevo' } });
      const afterRename = { filter: report.filter, lookupFilter: report.params[1].lookup.filter, lblText: lbl.text, qparam: report.ds.qparams[0].param };
      document.getElementById('pd_0').onclick();
      return { dupRejected, afterRename, qparamsAfterDel: report.ds.qparams.length };
    `);
    assert.deepEqual(JSON.parse(JSON.stringify(res)), {
      dupRejected: true,
      afterRename: { filter: '[A] = ?nuevo AND [B] = ?p10', lookupFilter: '[X] = ?nuevo', lblText: '=Concat(?nuevo, ?p10)', qparam: 'nuevo' },
      qparamsAfterDel: 0,
    });
  });

  it('sincroniza Margins con la altura de TopMargin y BottomMargin (propiedades y arrastre)', () => {
    const app = createApp();
    app.run(`
      select(null);
      document.getElementById('f_2').oninput({ target: { value: '120' } });
      select({ band: report.bands.find(b => b.type === 'BottomMargin') });
      document.getElementById('f_height').oninput({ target: { value: '75' } });
    `);
    assert.equal(app.run(`return report.bands.find(b => b.type === 'TopMargin').height;`), 120);
    assert.equal(app.run(`return report.margins[3];`), 75);

    app.run(`bandResize({ stopPropagation(){}, clientY: 0 }, report.bands.find(b => b.type === 'TopMargin'), { style: {} });`);
    app.emit('pointermove', { clientY: 30 });
    app.emit('pointerup', {});
    assert.equal(app.run(`return report.margins[2];`), 150);
  });

  it('redimensiona XRTable, recorta RowSpan inválido y evita x < 0 al arrastrar', () => {
    const app = createApp();
    app.run(`
      const tbl = addControl('XRTable', report.bands.find(b => b.type === 'Detail'));
      drag({ stopPropagation(){}, clientX: 0, clientY: 0 }, sel.band, tbl, page.querySelector('.ctl.sel'), true, sel.band);
    `);
    app.emit('pointermove', { clientX: 60, clientY: 0 });
    app.emit('pointerup', {});
    assert.equal(app.run(`return sum(sel.ctl.cols);`), 360);

    app.run(`
      sel.ctl.w = contentWidth() + 50;
      drag({ stopPropagation(){}, clientX: 0, clientY: 0 }, sel.band, sel.ctl, page.querySelector('.ctl.sel'), false, sel.band);
    `);
    app.emit('pointermove', { clientX: 40, clientY: 0 });
    app.emit('pointerup', {});
    assert.equal(app.run(`return sel.ctl.x;`), 0);

    const clamped = app.run(`
      const t = sel.ctl;
      t.rows[0].cells = [{ text: 'a', span: 2, rowSpan: 2 }, { text: 'x', span: 1, rowSpan: 1 }];
      t.rows[1].cells = [{ text: '', span: 1, rowSpan: 1 }, { text: '', span: 1, rowSpan: 1 }, { text: 'y', span: 1, rowSpan: 1 }];
      resizeTable(t, 2, 2);
      return t.rows[0].cells[0].rowSpan;
    `);
    assert.equal(clamped, 1);
  });

  it('soporta Undo/Redo, Ctrl+D con hijos de XRPanel, flechas y vista previa JSON', () => {
    const app = createApp();
    const res = app.run(`
      const initialDirty = dirty;
      const detail = report.bands.find(b => b.type === 'Detail');
      const lbl = addControl('XRLabel', detail); lbl.text = '=[Nombre]'; snapshot();
      const panel = addControl('XRPanel', detail);
      panel.controls.push({ type: 'XRLabel', name: uniqueName('label'), x: 5, y: 5, w: 60, h: 20, text: 'Hijo', fontFamily: 'Arial', fontSize: 9.75, bold: false, fontStyles: [], align: 'TopLeft', attrs: [] });
      snapshot();
      const dup = duplicateControl(detail, panel);
      const countBeforeUndo = report.bands.find(b => b.type === 'Detail').controls.length;
      undo();
      const countAfterUndo = report.bands.find(b => b.type === 'Detail').controls.length;
      redo();
      const countAfterRedo = report.bands.find(b => b.type === 'Detail').controls.length;
      const curDetail = report.bands.find(b => b.type === 'Detail');
      select({ band: curDetail, ctl: curDetail.controls[0] });
      const sample = { items: [{ Nombre: 'Ana' }, { Nombre: 'Luis' }] };
      report.ds = { name: 'j1', json: JSON.stringify(sample), connectionName: '', schema: jsonSchema(sample), dataMember: 'items' };
      const prevHtml = buildJsonPreview();
      return {
        initialDirty, dirty,
        dupName: dup.name, dupChildName: dup.controls[0].name,
        countBeforeUndo, countAfterUndo, countAfterRedo,
        previewHasRows: prevHtml.includes('Ana') && prevHtml.includes('Luis'),
      };
    `);
    assert.deepEqual({ ...res }, {
      initialDirty: false, dirty: true,
      dupName: 'panel2', dupChildName: 'label3',
      countBeforeUndo: 3, countAfterUndo: 2, countAfterRedo: 3,
      previewHasRows: true,
    });

    app.emit('keydown', { key: 'ArrowRight', preventDefault() {} });
    app.emit('keydown', { key: 'ArrowDown', shiftKey: true, preventDefault() {} });
    assert.deepEqual(JSON.parse(JSON.stringify(app.run(`return [sel.ctl.x, sel.ctl.y];`))), [5, 1]);
  });

  it('soporta estilo por celda en XRTable, propiedades de banda, bordes y XRLine vertical', () => {
    const app = createApp();
    const res = app.run(`
      const detail = report.bands.find(b => b.type === 'Detail');
      const gh = addGroup(report.bands);
      select({ band: gh });
      setAttr(gh, 'RepeatEveryPage', 'true');
      setAttr(gh, 'KeepTogether', 'true');
      setAttr(gh, 'PageBreak', 'BeforeBand');
      const tbl = addControl('XRTable', detail);
      cellSel = { c: tbl, i: 0, j: 0 };
      setAttr(tbl.rows[0].cells[0], 'TextFormatString', '{0:C2}');
      setAttr(tbl.rows[0].cells[0], 'BackColor', '#eeeeee');
      setAttr(tbl.rows[0].cells[0], 'TextAlignment', 'MiddleRight');
      setAttr(tbl.rows[0].cells[0], 'Font', 'Arial, 9.75pt, style=Bold');
      const ln = addControl('XRLine', detail);
      setAttr(ln, 'LineDirection', 'Vertical');
      setAttr(ln, 'LineWidth', '3');
      setAttr(ln, 'LineStyle', 'Dash');
      setAttr(ln, 'ForeColor', 'Navy');
      const xml = toRepx(report);
      return {
        rtOk: toRepx(fromRepx(xml).report) === xml,
        hasBandProps: /RepeatEveryPage="true" KeepTogether="true" PageBreak="BeforeBand"/.test(xml),
        hasCellStyle: /TextFormatString="\\{0:C2\\}" BackColor="#eeeeee" TextAlignment="MiddleRight" Font="Arial, 9.75pt, style=Bold"/.test(xml),
        hasLineStyle: /LineDirection="Vertical" LineWidth="3" LineStyle="Dash" ForeColor="Navy"/.test(xml),
        lineSvgVert: lineSvg(ln).includes('x1="50%" y1="0" x2="50%" y2="100%"') && lineSvg(ln).includes('stroke-dasharray="6,3"'),
      };
    `);
    assert.deepEqual({ ...res }, { rtOk: true, hasBandProps: true, hasCellStyle: true, hasLineStyle: true, lineSvgVert: true });
  });

  it('soporta selección múltiple, alineación/distribución y arrastrar campos a una banda', () => {
    const app = createApp();
    const res = app.run(`
      const detail = report.bands.find(b => b.type === 'Detail');
      detail.height = 100;
      const a = addControl('XRLabel', detail); a.x = 10; a.y = 10; a.w = 80;
      const b = addControl('XRLabel', detail); b.x = 120; b.y = 40; b.w = 60;
      const c = addControl('XRLabel', detail); c.x = 250; c.y = 20; c.w = 60;
      multiSel = [{ band: detail, ctl: a }, { band: detail, ctl: b }, { band: detail, ctl: c }];
      sel = multiSel[0];
      alignSelected('top');
      const afterTop = [a.y, b.y, c.y];
      alignSelected('distH');
      const afterDistH = [a.x, b.x, c.x];
      alignSelected('sameW');
      const afterSameW = [a.w, b.w, c.w];
      return { afterTop, afterDistH, afterSameW };
    `);
    assert.deepEqual(JSON.parse(JSON.stringify(res)), {
      afterTop: [10, 10, 10],
      afterDistH: [10, 140, 250],
      afterSameW: [80, 80, 80],
    });
    // ArrowRight mueve los 3 controles juntos
    app.emit('keydown', { key: 'ArrowRight', preventDefault() {} });
    assert.deepEqual(JSON.parse(JSON.stringify(app.run(`return multiSel.map(s => s.ctl.x);`))), [15, 145, 255]);
    // Delete borra los 3 controles juntos
    app.emit('keydown', { key: 'Delete' });
    assert.equal(app.run(`return report.bands.find(b => b.type === 'Detail').controls.length;`), 0);
  });

  it('renderiza vista previa JSON con grupos, orden, totales (sumSum/sumCount), TextFormatString y sub-informes', () => {
    const app = createApp();
    const htmlOut = app.run(`
      const data = {
        pedidos: [
          { cat: 'B', nombre: 'Zeta', precio: 20, lineas: [{ prod: 'L1' }, { prod: 'L2' }] },
          { cat: 'A', nombre: 'Alfa', precio: 10.5, lineas: [{ prod: 'L3' }] },
          { cat: 'A', nombre: 'Beta', precio: 14.5, lineas: [] },
        ]
      };
      report.ds = { name: 'j1', json: JSON.stringify(data), connectionName: '', schema: jsonSchema(data), dataMember: 'pedidos' };
      const detail = report.bands.find(b => b.type === 'Detail');
      detail.fields = [{ field: 'nombre', sort: 'Descending' }];
      const lblName = addControl('XRLabel', detail); lblName.text = '=[nombre]';
      const lblPrice = addControl('XRLabel', detail); lblPrice.text = '=[precio]'; setAttr(lblPrice, 'TextFormatString', '{0:F2}');
      const gh = addGroup(report.bands); gh.fields = [{ field: 'cat', sort: 'Ascending' }];
      const lblCat = addControl('XRLabel', gh); lblCat.text = '=Grupo: [cat]';
      const gf = mkBand('GroupFooter', 30, { name: uniqueName('GroupFooter'), level: gh.level, union: 'None' });
      report.bands.push(gf); report.bands.sort(bandSort);
      const lblSum = addControl('XRLabel', gf); lblSum.text = '=sumSum([precio])'; setAttr(lblSum, 'TextFormatString', 'Sub={0:F2}');
      const rf = mkBand('ReportFooter', 30, { name: 'ReportFooter' }); report.bands.push(rf); report.bands.sort(bandSort);
      const lblCnt = addControl('XRLabel', rf); lblCnt.text = '=sumCount()'; setAttr(lblCnt, 'TextFormatString', 'Total={0}');
      const sub = addDetailReport(report.bands); sub.source = 'j1'; sub.dataMember = 'pedidos.lineas';
      const lblSub = addControl('XRLabel', sub.bands[0]); lblSub.text = '=[prod]';
      return buildJsonPreview();
    `);
    assert.ok(htmlOut.includes('Grupo: A') && htmlOut.includes('Grupo: B'));
    assert.ok(htmlOut.indexOf('Grupo: A') < htmlOut.indexOf('Grupo: B')); // orden de grupo Ascending
    assert.ok(htmlOut.indexOf('Beta') < htmlOut.indexOf('Alfa')); // orden del detalle Descending dentro de A
    assert.ok(htmlOut.includes('10.50') && htmlOut.includes('Sub=25.00') && htmlOut.includes('Sub=20.00'));
    assert.ok(htmlOut.includes('Total=3'));
    assert.ok(htmlOut.includes('L1') && htmlOut.includes('L2') && htmlOut.includes('L3'));
  });
});

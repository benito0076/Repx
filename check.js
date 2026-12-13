// Prueba: crea controles con la UI, exporta a .repx, lo vuelve a importar y compara.
// Ejecutar: node check.js   (requiere playwright)
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href);

  await page.click('[data-add="XRLabel"]');
  await page.fill('#f_text', '=[Cliente]');
  await page.fill('#f_fontSize', '14');
  await page.check('#f_bold');
  await page.click('[data-add="XRLine"]');
  // arrastrar la línea 50px a la derecha
  const box = await page.locator('.ctl.XRLine').boundingBox();
  await page.mouse.move(box.x + 50, box.y + 2); await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 2); await page.mouse.up();

  await page.click('[data-add="XRTable"]');
  await page.fill('#t_cols', '2'); await page.dispatchEvent('#t_cols', 'change');
  await page.fill('#cell_0_0', 'Producto');
  await page.fill('#cell_1_1', '=[Precio]');
  await page.fill('#col_0', '200'); await page.dispatchEvent('#col_0', 'change'); // tabla: 200 + 150 = 350
  await page.click('#cell_0_0'); await page.click('#t_merge');                  // fila 1: una celda de 350
  await page.click('[data-add="XRTable"]');
  await page.click('#cell_0_1'); await page.click('#t_merge'); await page.click('#t_split'); // combinar y separar deja la tabla igual
  // arrastrar el borde entre las columnas 1 y 2 de table4 (100|100|100) 22px a la derecha -> se ajusta a 120|80
  const g = await page.locator('.ctl.sel .cg[data-k="0"]').boundingBox();
  await page.mouse.move(g.x + 3, g.y + 5); await page.mouse.down();
  await page.mouse.move(g.x + 25, g.y + 5); await page.mouse.up();
  assert.strictEqual(await page.inputValue('#col_0'), '120');
  assert.strictEqual(await page.inputValue('#col_1'), '80');
  // vertical: table4 pasa a 3 filas; la celda (0,2) baja dos filas; Separar quita la fusión vertical y se vuelve a fusionar
  await page.fill('#t_rows', '3'); await page.dispatchEvent('#t_rows', 'change');
  await page.fill('#cell_1_2', 'abajo');
  await page.click('#cell_0_2'); await page.click('#t_mergeDown'); await page.click('#t_mergeDown');
  assert.strictEqual(await page.locator('#cell_1_2').count(), 0); // tapada
  assert.strictEqual(await page.inputValue('#cell_0_2'), 'abajo');
  await page.click('#t_split'); assert.strictEqual(await page.locator('#cell_1_2').count(), 1);
  await page.click('#cell_0_2'); await page.click('#t_mergeDown');
  await page.click('#cell_0_0'); await page.click('#t_mergeDown');
  await page.click('#cell_1_1'); await page.click('#t_merge'); // la fila 2 tiene la celda 1_2 tapada: debe negarse
  assert.strictEqual(await page.locator('#cell_1_2').count(), 0);
  page.on('dialog', d => d.accept()); // acepta los confirm() de reemplazar fuente
  // fuente de datos JSON: se carga un ejemplo, se elige la lista y se inserta un campo en la etiqueta label1
  await page.click('#reportProps');
  const sample = { results: [{ city: 'Madrid', total: 5 }, { country: 'ES', price: 1.5, ok: true }], meta: { title: 'x' } };
  await page.setInputFiles('#ds_file', { name: 'd.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sample)) });
  assert.strictEqual(await page.inputValue('#ds_member'), 'results');
  assert.deepStrictEqual(await page.locator('#fields div').allTextContents(), ['city', 'total', 'country', 'price', 'ok']);
  await page.evaluate(() => { const band = report.bands.find(b => b.type === 'Detail'); select({ band, ctl: band.controls.find(c => c.name === 'label1') }); });
  await page.click('#fields div >> text=country');
  assert.strictEqual(await page.inputValue('#f_text'), '=[country]');
  await page.click('#reportProps'); await page.selectOption('#ds_member', '');
  assert.deepStrictEqual(await page.locator('#fields div').allTextContents(), ['meta.title']);
  await page.selectOption('#ds_member', 'results');
  await page.click('[data-add="XRPictureBox"]');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#p_file', { name: 'logo.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('.ctl.XRPictureBox img');

  const { before, xml, after } = await page.evaluate(() => {
    const xml = toRepx(report);
    return { before: report, xml, after: fromRepx(xml).report };
  });
  assert.match(xml, /Font="Arial, 14pt, style=Bold"/);
  const line = after.bands.find(b => b.type === 'Detail').controls.find(c => c.type === 'XRLine');
  assert.strictEqual(line.x, 50);
  assert.match(xml, /ControlType="XRTableCell" Name="table1_r1c1" Weight="350" Padding="2,2,0,0,100" Text="Producto"/);
  assert.match(xml, /Name="label1"[^\n]*Expression="\[country\]"/);
  assert.match(xml, /Name="table1_r2c1" Weight="200"/);
  assert.match(xml, /Name="table1" SizeF="350,50"/);
  assert.match(xml, /Name="table2_r1c3" Weight="100" RowSpan="2"/);
  assert.match(xml, /Name="table2_r1c1" Weight="120" RowSpan="2"/);
  assert.match(xml, /Name="table2_r2c3" Weight="100" Padding="2,2,0,0,100" Text=""/); // tapada pero presente
  assert.match(xml, /PropertyName="Text" Expression="\[Precio\]"/);
  assert.match(xml, /ControlType="XRPictureBox" Name="picturebox1" .*Sizing="ZoomImage" ImageSource="img,iVBOR/);
  assert.match(xml, /DataMember="results" DataSource="#Ref-0"/);
  const ds = Buffer.from(xml.match(/<ComponentStorage>\s*<Item1 Ref="0" ObjectType="DevExpress.DataAccess.Json.JsonDataSource,DevExpress.DataAccess.v24.2" Name="jsonDataSource1" Base64="([^"]+)"/)[1], 'base64').toString();
  assert.match(ds, /^<JsonDataSource Name="jsonDataSource1"><Source SourceType="DevExpress.DataAccess.Json.CustomJsonSource" Json="\{&quot;results&quot;/);
  assert.match(ds, /<Node Name="results" Selected="true" NodeType="Array"><Node Name="city" Type="System.String" Selected="true" NodeType="Property" \/><Node Name="total" Type="System.Nullable`1\[System.Int64\]"/);
  const refs = [...xml.matchAll(/Ref="(\d+)"/g)].map(m => +m[1]).filter(n => n > 0);
  assert.deepStrictEqual(refs, refs.map((_, i) => i + 1)); // Refs únicos y consecutivos
  assert.deepStrictEqual(after, before);

  // fuente SQL Server: SQL personalizado con campos detectados del SELECT, y luego modo tabla
  await page.click('#reportProps'); await page.click('#ds_sql');
  await page.fill('#ds_conn', 'NWind');
  await page.fill('#ds_text', 'SELECT ProductID, ProductName AS Nombre FROM Products WHERE UnitPrice > 10');
  await page.click('#ds_detect');
  assert.strictEqual(await page.inputValue('#ds_fields'), 'ProductID String\nNombre String');
  await page.fill('#ds_fields', 'ProductID Int32\nNombre String'); await page.dispatchEvent('#ds_fields', 'change');
  assert.deepStrictEqual(await page.locator('#fields div').allTextContents(), ['ProductID', 'Nombre']);
  const sqlOf = x => Buffer.from(x.match(/ObjectType="DevExpress.DataAccess.Sql.SqlDataSource,DevExpress.DataAccess.v24.2" Name="sqlDataSource1" Base64="([^"]+)"/)[1], 'base64').toString();
  const roundTrip = () => page.evaluate(() => { const x = toRepx(report); return { x, same: toRepx(fromRepx(x).report) === x && !fromRepx(x).report.ds.raw }; });
  let rt = await roundTrip();
  assert.ok(rt.same);
  assert.match(rt.x, /DataMember="Query" DataSource="#Ref-0"/);
  assert.strictEqual(sqlOf(rt.x), '<SqlDataSource Name="sqlDataSource1"><Connection Name="NWind" FromAppConfig="true" /><Query Type="CustomSqlQuery" Name="Query"><Sql>SELECT ProductID, ProductName AS Nombre FROM Products WHERE UnitPrice &gt; 10</Sql></Query><ResultSchema><DataSet Name="sqlDataSource1"><View Name="Query"><Field Name="ProductID" Type="Int32" /><Field Name="Nombre" Type="String" /></View></DataSet></ResultSchema><ConnectionOptions CloseConnection="true" /></SqlDataSource>');

  // parámetros: @ del SQL -> parámetros del informe creados automáticamente; tipo, valor y filtro del informe
  await page.fill('#ds_text', "SELECT ProductID, ProductName AS Nombre FROM Products WHERE UnitPrice > @minPrice AND Name <> '@noEsParam' AND Date >= @desde AND UnitPrice < @minPrice * 10");
  await page.click('#ds_qdetect');
  assert.deepStrictEqual(await page.locator('[id^=pn_]').evaluateAll(es => es.map(e => e.value)), ['minPrice', 'desde']);
  await page.selectOption('#pt_0', 'Decimal'); await page.fill('#pv_0', '10.5');
  await page.selectOption('#pt_1', 'DateTime'); await page.fill('#pv_1', '2024-01-31'); await page.uncheck('#pvis_1');
  await page.fill('#f_filter', '[Nombre] <> ?minPrice');
  await page.fill('#pn_0', 'precioMin'); await page.dispatchEvent('#pn_0', 'change'); // renombrar mantiene el enlace
  assert.strictEqual(await page.inputValue('#qp_0'), 'precioMin');
  assert.deepStrictEqual(await page.locator('#fields div').allTextContents(), ['ProductID', 'Nombre', '?precioMin', '?desde']);
  rt = await roundTrip();
  assert.ok(rt.same);
  assert.match(sqlOf(rt.x), /<Query Type="CustomSqlQuery" Name="Query"><Parameter Name="minPrice" Type="DevExpress.DataAccess.Expression">\(System.Decimal\)\(\?precioMin\)<\/Parameter><Parameter Name="desde" Type="DevExpress.DataAccess.Expression">\(System.DateTime\)\(\?desde\)<\/Parameter><Sql>/);
  assert.match(rt.x, /FilterString="\[Nombre\] &lt;&gt; \?precioMin" Font="Arial, 9.75pt">\n  <Parameters>\n    <Item1 Ref="4" Description="minPrice" ValueInfo="10.5" Name="precioMin" Type="#Ref-2" \/>\n    <Item2 Ref="5" Visible="false" Description="desde" ValueInfo="2024-01-31" Name="desde" Type="#Ref-3" \/>\n  <\/Parameters>/);
  assert.match(rt.x, /<ObjectStorage>\n    <Item1 ObjectType="DevExpress.XtraReports.Serialization.ObjectStorageInfo, DevExpress.XtraReports.v24.2" Ref="2" Content="System.Decimal" Type="System.Type" \/>\n    <Item2 [^\n]*Ref="3" Content="System.DateTime" Type="System.Type" \/>\n  <\/ObjectStorage>\n<\/XtraReportsLayoutSerializer>/);
  const allRefs = [...rt.x.matchAll(/ Ref="(\d+)"/g)].map(m => m[1]);
  assert.strictEqual(new Set(allRefs).size, allRefs.length); // Refs únicos

  // parámetro de varios valores con lista de valores, enlazado al SQL con JOIN / STRING_SPLIT
  await page.fill('#ds_text', (await page.inputValue('#ds_text')) + " AND CategoryID IN (SELECT value FROM STRING_SPLIT(@cats, ','))");
  await page.click('#ds_qdetect'); // @minPrice ya está enlazado a precioMin: no debe crear otro parámetro
  assert.deepStrictEqual(await page.locator('[id^=pn_]').evaluateAll(es => es.map(e => e.value)), ['precioMin', 'desde', 'cats']);
  await page.selectOption('#pt_2', 'Int32'); await page.check('#pm_2');
  await page.selectOption('#pk_2', 'static');
  await page.fill('#pl_2', '1 = Bebidas\n2 = Lácteos\n3'); await page.dispatchEvent('#pl_2', 'change');
  await page.fill('#pv_2', '1|3'); await page.check('#pan_2');
  assert.match(await page.locator('#props').innerText(), /STRING_SPLIT\(@cats, ','\)/); // pista bajo @cats
  assert.match(await page.locator('#props').innerText(), /\[Campo\] In \(\?cats\)/);   // pista para el filtro
  rt = await roundTrip();
  assert.ok(rt.same);
  assert.match(sqlOf(rt.x), /<Parameter Name="cats" Type="DevExpress.DataAccess.Expression">\(System.String\)\(JOIN\(\?cats\)\)<\/Parameter>/);
  const [, vsRef, tRef] = rt.x.match(/<Item3 Ref="\d+" Description="cats" ValueSourceSettings="#Ref-(\d+)" MultiValue="true" ValueInfo="1\|3" AllowNull="true" Name="cats" Type="#Ref-(\d+)" \/>/);
  assert.match(rt.x, new RegExp(`Ref="${tRef}" Content="System.Int32" Type="System.Type"`));
  const lk = rt.x.match(new RegExp(`<Item\\d+ Ref="${vsRef}" ObjectType="DevExpress.XtraReports.Parameters.StaticListLookUpSettings, DevExpress.Printing.v24.2.Core">\\n      <LookUpValues>\\n([\\s\\S]*?)\\n      </LookUpValues>`))[1];
  const vals = [...lk.matchAll(/Value="#Ref-(\d+)"( Description="([^"]*)")?/g)].map(m => [rt.x.match(new RegExp(`Ref="${m[1]}" Content="([^"]*)" Type="System.Int32" />`))[1], m[3]]);
  assert.deepStrictEqual(vals, [['1', 'Bebidas'], ['2', 'Lácteos'], ['3', undefined]]);

  await page.selectOption('#ds_qmode', 'table'); await page.fill('#ds_table', 'Products'); await page.fill('#ds_qname', 'Products');
  rt = await roundTrip();
  assert.ok(rt.same);
  assert.match(sqlOf(rt.x), /<Query Type="SelectQuery" Name="Products"><Tables><Table Name="Products" \/><\/Tables><Columns><Column Table="Products" Name="ProductID" \/><Column Table="Products" Name="Nombre" \/><\/Columns><\/Query>/);
  // lista de valores desde otra fuente de datos (DynamicListLookUpSettings)
  await page.click('#ds_add');
  assert.strictEqual(await page.inputValue('#ds_name'), 'sqlDataSource2');
  await page.fill('#ds_text', 'SELECT CategoryID, CategoryName FROM Categories'); await page.click('#ds_detect');
  await page.selectOption('#pk_2', 'dyn');
  await page.selectOption('#pksource_2', 'sqlDataSource2');
  await page.selectOption('#pkvalueMember_2', 'CategoryID'); await page.selectOption('#pkdisplayMember_2', 'CategoryName');
  rt = await roundTrip();
  assert.ok(rt.same);
  assert.doesNotMatch(rt.x, /StaticListLookUpSettings/);
  const dynRef = rt.x.match(/Description="cats" ValueSourceSettings="#Ref-(\d+)"/)[1];
  const dynItem = rt.x.match(new RegExp(`<Item\\d+ Ref="${dynRef}" ObjectType="DevExpress.XtraReports.Parameters.DynamicListLookUpSettings, DevExpress.Printing.v24.2.Core" DataSource="#Ref-(\\d+)" DataMember="Query" ValueMember="CategoryID" DisplayMember="CategoryName" />`));
  assert.ok(dynItem, 'DynamicListLookUpSettings');
  assert.match(rt.x, new RegExp(`<Item\\d+ Ref="${dynItem[1]}" ObjectType="DevExpress.DataAccess.Sql.SqlDataSource,DevExpress.DataAccess.v24.2" Name="sqlDataSource2" Base64="`));
  assert.match(rt.x, /Ref="0" ObjectType="DevExpress.DataAccess.Sql.SqlDataSource,DevExpress.DataAccess.v24.2" Name="sqlDataSource1"/);
  // renombrar la fuente mantiene la lista; quitarla la quita
  await page.fill('#ds_name', 'categorias'); await page.dispatchEvent('#ds_name', 'change');
  assert.strictEqual(await page.evaluate(() => report.params[2].lookup.source), 'categorias');
  assert.ok((await roundTrip()).same);
  await page.click('#ds_del');
  assert.strictEqual(await page.evaluate(() => report.params[2].lookup), null);
  assert.strictEqual(await page.evaluate(() => report.sources.length), 0);
  await page.selectOption('#ds_pick', '0');

  // bandas de grupo: dos grupos, pie con total, orden de niveles
  const selBand = name => page.evaluate(n => select({ band: flatBands().map(x => x.band).find(b => b.name === n) }), name);
  await selBand('Detail');
  await page.selectOption('#addBand', 'group');
  await page.fill('#g_fields', 'Pais\nCiudad desc'); await page.dispatchEvent('#g_fields', 'change');
  await page.selectOption('#f_union', 'WithFirstDetail');
  await page.check('#g_footer');
  await selBand('Detail'); await page.fill('#g_fields', 'Fecha desc'); await page.dispatchEvent('#g_fields', 'change');
  assert.match(await page.evaluate(() => toRepx(report)), /ControlType="DetailBand" Name="Detail" HeightF="\d+">\n      <SortFields>\n        <Item1 Ref="\d+" FieldName="Fecha" SortOrder="Descending" \/>\n      <\/SortFields>\n      <Controls>/);
  await selBand('Detail'); await page.selectOption('#addBand', 'group'); // GroupHeader2, interior (Level 0)
  await page.fill('#g_fields', 'Producto sin orden'); await page.dispatchEvent('#g_fields', 'change');
  const order = () => page.evaluate(() => report.bands.map(b => b.name + (b.level != null ? ':' + b.level : '')).join(' '));
  assert.strictEqual(await order(), 'TopMargin ReportHeader PageHeader GroupHeader1:1 GroupHeader2:0 Detail GroupFooter1:1 PageFooter BottomMargin');
  await page.evaluate(() => { const f = report.bands.find(b => b.name === 'GroupFooter1'); select({ band: f }); addControl('XRLabel', f).text = '=sumSum([Precio])'; });
  rt = await roundTrip();
  assert.ok(rt.same);
  assert.match(rt.x, /<Item4 Ref="\d+" ControlType="GroupHeaderBand" Name="GroupHeader1" GroupUnion="WithFirstDetail" Level="1" HeightF="30">\n      <GroupFields>\n        <Item1 Ref="\d+" FieldName="Pais" \/>\n        <Item2 Ref="\d+" FieldName="Ciudad" SortOrder="Descending" \/>\n      <\/GroupFields>\n    <\/Item4>/);
  assert.match(rt.x, /<Item5 Ref="\d+" ControlType="GroupHeaderBand" Name="GroupHeader2" HeightF="30">\n      <GroupFields>\n        <Item1 Ref="\d+" FieldName="Producto" SortOrder="None" \/>/);
  assert.match(rt.x, /ControlType="GroupFooterBand" Name="GroupFooter1" Level="1" HeightF="30">\n      <Controls>\n        <Item1 [^\n]*><Summary Ref="\d+" Running="Group" \/><ExpressionBindings><Item1 Ref="\d+" EventName="BeforePrint" PropertyName="Text" Expression="sumSum\(\[Precio\]\)" \/><\/ExpressionBindings><\/Item1>/);
  await selBand('GroupHeader2'); await page.click('#g_out'); // pasa a ser el exterior; el pie sigue al grupo 1
  assert.strictEqual(await order(), 'TopMargin ReportHeader PageHeader GroupHeader2:1 GroupHeader1:0 Detail GroupFooter1:0 PageFooter BottomMargin');
  await selBand('GroupHeader1'); await page.click('#delBand');
  assert.strictEqual(await order(), 'TopMargin ReportHeader PageHeader GroupHeader2:0 Detail PageFooter BottomMargin');
  assert.ok((await roundTrip()).same);

  // sub-informes (DetailReportBand): bandas propias, grupos dentro, niveles, campos de sus datos
  await selBand('Detail'); await page.selectOption('#addBand', 'sub');
  await page.fill('#dr_member', 'Products.Lineas'); await page.dispatchEvent('#dr_member', 'change');
  await selBand('Detail1'); await page.selectOption('#addBand', 'group');            // grupo dentro del sub-informe
  assert.strictEqual(await page.evaluate(() => report.bands.find(b => b.name === 'DetailReport1').bands.map(b => b.name).join(' ')), 'GroupHeader1 Detail1');
  await page.evaluate(() => { select({ band: report.bands.find(b => b.name === 'DetailReport1') }); addControl('XRLabel').text = '=[Cantidad]'; });
  await selBand('Detail'); await page.selectOption('#addBand', 'sub');                // segundo sub-informe: Level 1
  rt = await roundTrip();
  assert.ok(rt.same);
  assert.match(rt.x, /\n    <Item\d+ Ref="\d+" ControlType="DetailReportBand" Name="DetailReport1" Level="0" DataMember="Products.Lineas" DataSource="#Ref-0">\n      <Bands>\n        <Item1 Ref="\d+" ControlType="GroupHeaderBand" Name="GroupHeader1" HeightF="30" \/>\n        <Item2 Ref="\d+" ControlType="DetailBand" Name="Detail1" HeightF="30">\n          <Controls>\n            <Item1 [^\n]*Expression="\[Cantidad\]" \/><\/ExpressionBindings><\/Item1>\n          <\/Controls>\n        <\/Item2>\n      <\/Bands>\n    <\/Item\d+>\n    <Item\d+ Ref="\d+" ControlType="DetailReportBand" Name="DetailReport2" Level="1" DataSource="#Ref-0">/);
  await selBand('DetailReport1'); await page.click('#delBand');
  assert.strictEqual(await page.evaluate(() => report.bands.filter(b => b.type === 'DetailReport').map(b => b.name + ':' + b.level).join()), 'DetailReport2:0');
  // campos del sub-informe con una fuente JSON: los de la lista anidada
  assert.deepStrictEqual(await page.evaluate(() => {
    const data = { pedidos: [{ id: 1, lineas: [{ producto: 'a', cantidad: 2 }] }] };
    report.ds = { name: 'json1', json: JSON.stringify(data), connectionName: '', schema: jsonSchema(data), dataMember: 'pedidos' };
    const d = report.bands.find(b => b.type === 'DetailReport'); d.source = 'json1'; d.dataMember = 'pedidos.lineas';
    return [ctxFields(report.bands.find(b => b.type === 'Detail')), ctxFields(d.bands[0])];
  }), [['id'], ['producto', 'cantidad']]);

  // regresión: pie de grupo dentro de un sub-informe (no debe tocar report.bands ni borrar BottomMargin)
  await selBand('Detail2');
  await page.selectOption('#addBand', 'group');
  await page.check('#g_footer');
  assert.strictEqual(await page.evaluate(() => report.bands.find(b => b.name === 'DetailReport2').bands.map(b => b.type).join(',')), 'GroupHeader,Detail,GroupFooter');
  assert.strictEqual(await page.evaluate(() => report.bands.some(b => b.type === 'GroupFooter')), false);
  assert.ok((await roundTrip()).same);
  await page.uncheck('#g_footer');
  assert.strictEqual(await page.evaluate(() => report.bands.find(b => b.name === 'DetailReport2').bands.map(b => b.type).join(',')), 'GroupHeader,Detail');
  assert.strictEqual(await page.evaluate(() => report.bands.some(b => b.type === 'BottomMargin')), true);

  // regresión: renombrar o eliminar una fuente actualiza DetailReportBand.source
  await page.click('#reportProps');
  await page.fill('#ds_name', 'ventas'); await page.dispatchEvent('#ds_name', 'change');
  assert.strictEqual(await page.evaluate(() => report.bands.find(b => b.name === 'DetailReport2').source), 'ventas');
  assert.ok((await roundTrip()).same);
  await page.click('#ds_del');
  assert.strictEqual(await page.evaluate(() => report.bands.find(b => b.name === 'DetailReport2').source), '');

  // regresión: sincronización de Margins <-> altura de TopMargin y BottomMargin
  await page.click('#reportProps');
  await page.fill('#f_2', '120');
  assert.strictEqual(await page.evaluate(() => report.bands.find(b => b.type === 'TopMargin').height), 120);
  await selBand('BottomMargin');
  await page.fill('#f_height', '80');
  assert.strictEqual(await page.evaluate(() => report.margins[3]), 80);

  // regresión: XSS en XRPictureBox.ImageSource, hijos de XRPanel, controles raw (XRBarCode), nombres únicos tras importar y bandas con '&'
  const panelAndXss = await page.evaluate(() => {
    const rawXml = `<?xml version="1.0" encoding="utf-8"?>
<XtraReportsLayoutSerializer SerializerVersion="24.2.3.0" Ref="1" ControlType="DevExpress.XtraReports.UI.XtraReport, DevExpress.XtraReports.v24.2, Version=24.2.3.0, Culture=neutral, PublicKeyToken=b88d1754d700e49a" Name="TestPanel" Margins="100, 100, 100, 100" PageWidth="850" PageHeight="1100" Version="24.2" Font="Arial, 9.75pt">
  <Bands>
    <Item1 Ref="2" ControlType="TopMarginBand" Name="TopMargin" HeightF="100" />
    <Item2 Ref="3" ControlType="DetailBand" Name="A&amp;B" HeightF="80">
      <Controls>
        <Item1 Ref="4" ControlType="XRPanel" Name="panel1" SizeF="220,60" LocationFloat="10, 10" Borders="All"><Controls><Item1 Ref="5" ControlType="XRLabel" Name="label1" SizeF="100,20" LocationFloat="5, 5" Font="Arial, 10pt" TextAlignment="TopLeft" Padding="2,2,0,0,100" Text="Dentro" /><Item2 Ref="6" ControlType="XRBarCode" Name="bc1" SizeF="50,20" LocationFloat="110, 5" /></Controls></Item1>
        <Item2 Ref="7" ControlType="XRPictureBox" Name="picturebox1" SizeF="50,50" LocationFloat="240, 10" Sizing="ZoomImage" ImageSource="img,&quot; onerror=&quot;window.__xss=1" />
      </Controls>
    </Item2>
    <Item3 Ref="8" ControlType="SubBand" Name="SubBand1" HeightF="20" />
    <Item4 Ref="9" ControlType="BottomMarginBand" Name="BottomMargin" HeightF="100" />
  </Bands>
</XtraReportsLayoutSerializer>`;
    const res = fromRepx(rawXml);
    report = res.report; select(null);
    const band = report.bands.find(b => b.type === 'Detail');
    const panel = band.controls.find(c => c.type === 'XRPanel');
    const child = panel.controls[0];
    const added = addControl('XRLabel', band);
    const img = document.querySelector('.ctl.XRPictureBox img');
    select({ band, ctl: child });
    const bandSelectVal = document.getElementById('f_band').value;
    const outXml = toRepx(report);
    const rtOk = toRepx(fromRepx(outXml).report) === outXml;
    return {
      skipped: res.skipped, childName: child.name, childText: child.text, addedName: added.name,
      rawKept: panel.controls[1]?.type === 'raw' && /ControlType="XRBarCode" Name="bc1"/.test(outXml),
      xss: !!window.__xss, hasOnError: img.hasAttribute('onerror'), bandSelectVal, rtOk,
      nestedRendered: !!document.querySelector('.ctl.XRPanel .ctl.XRLabel'),
    };
  });
  assert.deepStrictEqual(panelAndXss, {
    skipped: 1, childName: 'label1', childText: 'Dentro', addedName: 'label2', rawKept: true,
    xss: false, hasOnError: false, bandSelectVal: 'A&B', rtOk: true, nestedRendered: true,
  });

  // regresión: redimensionar XRTable actualiza el lienzo y arrastrar control más ancho que la página no da x < 0
  await page.click('[data-add="XRTable"]');
  const rz = await page.locator('.ctl.sel .rz').boundingBox();
  await page.mouse.move(rz.x + 4, rz.y + 4); await page.mouse.down();
  await page.mouse.move(rz.x + 64, rz.y + 4); await page.mouse.up();
  assert.strictEqual(await page.evaluate(() => {
    const cols = getComputedStyle(document.querySelector('.ctl.sel > span')).gridTemplateColumns.split(' ').map(parseFloat);
    return Math.round(cols.reduce((a, b) => a + b, 0));
  }), 360);
  await page.evaluate(() => { sel.ctl.w = contentWidth() + 50; render(); });
  const tb = await page.locator('.ctl.sel').boundingBox();
  await page.mouse.move(tb.x + 20, tb.y + 10); await page.mouse.down();
  await page.mouse.move(tb.x + 60, tb.y + 10); await page.mouse.up();
  assert.strictEqual(await page.evaluate(() => sel.ctl.x), 0);

  // regresión: sub-informe sin bandas no lanza error al añadir control o insertar campo
  assert.strictEqual(await page.evaluate(() => {
    const emptySub = mkBand('DetailReport', 0, { name: uniqueName('DetailReport'), level: 0, dataMember: '', source: '', bands: [] });
    report.bands.push(emptySub); select({ band: emptySub });
    const added = addControl('XRLabel', emptySub);
    insertField('=[Campo]');
    return added;
  }), null);

  // regresión punto 2: atributos de informe/control/celda, fuentes (familia+estilos), Summary Running="Report", tabla vacía y Base64 corrupto
  const fidelity = await page.evaluate(() => {
    const richXml = `<?xml version="1.0" encoding="utf-8"?>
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
</XtraReportsLayoutSerializer>`;
    const { report: r } = fromRepx(richXml);
    const out = toRepx(r);
    const emptyTbl = r.bands.find(b => b.type === 'Detail').controls.find(c => c.name === 'tEmpty');
    return {
      rtSame: toRepx(fromRepx(out).report) === out,
      hasReportAttrs: /ReportUnit="TenthsOfAMillimeter" Landscape="true" PaperKind="A4" Font="Segoe UI, 10pt"/.test(out),
      hasSummaryReport: /<Summary Ref="\d+" Running="Report" IgnoreNullValues="true" \/>/.test(out),
      hasLabelStyle: /Font="Calibri, 11pt, style=Bold, Italic" TextAlignment="MiddleRight" Padding="4,4,2,2,100" ForeColor="Navy" BackColor="LightGray" TextFormatString="\{0:C2\}"/.test(out),
      hasTableCustomBorders: /Name="t1" SizeF="200,40" LocationFloat="0, 0" Font="Calibri, 10pt, style=Italic" Borders="Bottom"/.test(out),
      hasCellAttrs: /Padding="5,5,1,1,100" BackColor="Beige" TextFormatString="\{0:N2\}"/.test(out),
      emptyTblValid: emptyTbl.cols.every(Number.isFinite) && emptyTbl.cols.length === 1,
      badBase64Raw: !!r.ds?.raw,
    };
  });
  assert.deepStrictEqual(fidelity, {
    rtSame: true, hasReportAttrs: true, hasSummaryReport: true, hasLabelStyle: true,
    hasTableCustomBorders: true, hasCellAttrs: true, emptyTblValid: true, badBase64Raw: true,
  });

  // regresión punto 2: parseador SQL (CTEs, cadenas con comas/from, comentarios, identificadores) y coherencia de parámetros
  assert.deepStrictEqual(await page.evaluate(() => ({
    cols: sqlColumns(`-- comentario con SELECT falso
      WITH cte AS (SELECT a, b FROM t0)
      SELECT /* bloque */ c, 'hola, from mundo' AS Etiqueta, [Mi, Col], Alias = x + 1 -- , omitido
      FROM cte WHERE x = 'it''s @no'`),
    params: [...new Set([...stripSql("SELECT * FROM T WHERE a = @p1 AND b = 'it''s @no' -- @c1\n /* @c2 */ AND c = @p2", true).matchAll(/(?<![@\w])@([A-Za-z_]\w*)/g)].map(m => m[1]))],
  })), { cols: ['c', 'Etiqueta', 'Mi, Col', 'Alias'], params: ['p1', 'p2'] });

  // regresión punto 2: renombrar parámetro actualiza expresiones y filtros; borrar limpia qparams; resizeTable ajusta RowSpan
  const paramAndResize = await page.evaluate(() => {
    report = newReport();
    report.ds = { kind: 'sql', name: 'sql1', connection: 'C', mode: 'sql', sql: 'SELECT 1 WHERE a=@p1', table: '', queryName: 'Q', fields: [], dataMember: 'Q', qparams: [{ name: 'p1', param: 'p1' }] };
    report.params = [newParam('p1'), newParam('p2')];
    report.filter = '[A] = ?p1 AND [B] = ?p10';
    report.params[1].lookup = { source: 'sql1', dataMember: 'Q', valueMember: 'a', displayMember: 'a', filter: '[X] = ?p1' };
    const lbl = addControl('XRLabel', report.bands.find(b => b.type === 'Detail')); lbl.text = '=Concat(?p1, ?p10)';
    renameParam('p1', 'nuevo');
    report.params[0].name = 'nuevo';
    const afterRename = { filter: report.filter, lookupFilter: report.params[1].lookup.filter, lblText: lbl.text, qparam: report.ds.qparams[0].param };
    select(null);
    document.getElementById('pd_0').onclick(); // borrar 'nuevo' debe limpiar qparams
    const qparamsAfterDel = report.ds.qparams.length;
    // resizeTable: si al redimensionar una celda con RowSpan ya no coincide con la fila de abajo, se recorta RowSpan
    const tbl = addControl('XRTable', report.bands.find(b => b.type === 'Detail')); // 2x3
    tbl.rows[0].cells = [{ text: 'a', span: 2, rowSpan: 2 }, { text: 'x', span: 1, rowSpan: 1 }];
    tbl.rows[1].cells = [{ text: '', span: 1, rowSpan: 1 }, { text: '', span: 1, rowSpan: 1 }, { text: 'y', span: 1, rowSpan: 1 }];
    resizeTable(tbl, 2, 2);
    // JSON en modo conexión: borrar temporalmente ConnectionName mantiene el modo conexión
    const jds = { name: 'json1', json: '{}', connectionName: '', schema: jsonSchema({}), dataMember: '' };
    report.ds = jds; select(null);
    document.getElementById('ds_mode').onchange({ target: { value: 'conn' } });
    document.getElementById('ds_conn').oninput({ target: { value: '' } });
    const stillConn = isJsonConn(jds) && jds.connectionName === '';
    // renombrar parámetro a un nombre ya existente se rechaza
    report.params = [newParam('p1'), newParam('p2')]; select(null);
    document.getElementById('pn_0').onchange({ target: { value: 'p2' } });
    const dupRejected = report.params[0].name === 'p1';
    return { afterRename, qparamsAfterDel, clampedRowSpan: tbl.rows[0].cells[0].rowSpan, stillConn, dupRejected };
  });
  assert.deepStrictEqual(paramAndResize, {
    afterRename: { filter: '[A] = ?nuevo AND [B] = ?p10', lookupFilter: '[X] = ?nuevo', lblText: '=Concat(?nuevo, ?p10)', qparam: 'nuevo' },
    qparamsAfterDel: 0,
    clampedRowSpan: 1,
    stillConn: true,
    dupRejected: true,
  });

  // regresión punto 2: XML malformado lanza error claro
  await assert.rejects(() => page.evaluate(() => fromRepx('<XtraReportsLayoutSerializer><Bands></XtraReportsLayoutSerializer>')), /XML no es válido/);

  // regresión punto 3: XRPageInfo, propiedades de formato, Undo/Redo, Ctrl+D, flechas, alto de banda, clic en celda y vista previa JSON
  const uxRes = await page.evaluate(() => {
    report = newReport(); inHistory = true; select(null); inHistory = false; resetHistory();
    const detail = report.bands.find(b => b.type === 'Detail');
    const lbl = addControl('XRLabel', detail);
    lbl.text = '=[Nombre]';
    setAttr(lbl, 'TextFormatString', '{0:C2}');
    setAttr(lbl, 'ForeColor', 'Navy');
    setAttr(lbl, 'BackColor', '#eef');
    setAttr(lbl, 'WordWrap', 'true');
    lbl.fontFamily = 'Calibri'; lbl.fontStyles = ['Italic'];
    snapshot();
    // Ctrl+D duplica con nombre único y desplazamiento
    const dup = duplicateControl(detail, lbl);
    // XRPageInfo con DateTime y formato
    const pi = addControl('XRPageInfo', report.bands.find(b => b.type === 'PageFooter'));
    pi.pageInfo = 'DateTime';
    setAttr(pi, 'TextFormatString', 'Fecha: {0:dd/MM/yyyy}');
    snapshot();
    const xml1 = toRepx(report);
    const rtOk = toRepx(fromRepx(xml1).report) === xml1;
    // Undo 1 revierte el formato/DateTime; Undo 2 quita el XRPageInfo; Redo x2 lo devuelve
    const beforeUndo = report.bands.find(b => b.type === 'PageFooter').controls.length;
    undo();
    const afterUndo1 = report.bands.find(b => b.type === 'PageFooter').controls[0].pageInfo;
    undo();
    const afterUndo2 = report.bands.find(b => b.type === 'PageFooter').controls.length;
    redo(); redo();
    const afterRedo = report.bands.find(b => b.type === 'PageFooter').controls[0].pageInfo;
    // Vista previa JSON
    const sample = { items: [{ Nombre: 'Ana' }, { Nombre: 'Luis' }] };
    report.ds = { name: 'j1', json: JSON.stringify(sample), connectionName: '', schema: jsonSchema(sample), dataMember: 'items' };
    const prevHtml = buildJsonPreview();
    return {
      dupName: dup.name, dupX: dup.x, dupY: dup.y, rtOk,
      hasPageInfoXml: /ControlType="XRPageInfo"[^\n]*PageInfo="DateTime" TextFormatString="Fecha: \{0:dd\/MM\/yyyy\}"/.test(xml1),
      beforeUndo, afterUndo1, afterUndo2, afterRedo,
      previewHasRows: prevHtml.includes('Ana') && prevHtml.includes('Luis'),
    };
  });
  assert.deepStrictEqual(uxRes, {
    dupName: 'label2', dupX: 10, dupY: 10, rtOk: true, hasPageInfoXml: true,
    beforeUndo: 1, afterUndo1: 'NumberOfTotal', afterUndo2: 0, afterRedo: 'DateTime', previewHasRows: true,
  });

  // flechas mueven el control seleccionado (+5px, Shift = +1px) y clic en celda del lienzo la selecciona
  await page.evaluate(() => { const d = report.bands.find(b => b.type === 'Detail'); select({ band: d, ctl: d.controls[0] }); });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  assert.deepStrictEqual(await page.evaluate(() => [sel.ctl.x, sel.ctl.y]), [5, 1]);
  await page.click('[data-add="XRTable"]');
  await page.click('.ctl.sel .td[data-i="1"][data-j="2"]');
  assert.deepStrictEqual(await page.evaluate(() => [cellSel.i, cellSel.j]), [1, 2]);
  // formato de celda individual desde el panel
  await page.fill('#cs_fmt', '{0:C2}'); await page.dispatchEvent('#cs_fmt', 'change');
  await page.check('#cs_bold');
  assert.match(await page.evaluate(() => toRepx(report)), /Name="table1_r2c3"[^\n]*TextFormatString="\{0:C2\}" Font="Arial, 9.75pt, style=Bold"/);

  // selección múltiple + alineación
  const alignRes = await page.evaluate(() => {
    const d = report.bands.find(b => b.type === 'Detail');
    const a = addControl('XRLabel', d); a.x = 10; a.y = 10; a.w = 80;
    const b = addControl('XRLabel', d); b.x = 120; b.y = 40; b.w = 60;
    multiSel = [{ band: d, ctl: a }, { band: d, ctl: b }]; sel = multiSel[0];
    alignSelected('left'); alignSelected('top');
    return [b.x, b.y];
  });
  assert.deepStrictEqual(alignRes, [10, 10]);

  assert.deepStrictEqual(errors, []);
  console.log('OK\n' + xml);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });

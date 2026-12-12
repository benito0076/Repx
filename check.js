// Prueba: crea controles con la UI, exporta a .repx, lo vuelve a importar y compara.
// Ejecutar: node check.js   (requiere playwright)
const { chromium } = require('playwright');
const assert = require('assert');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('file://' + __dirname + '/index.html');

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
  await page.click('[data-add="XRPictureBox"]');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#p_file', { name: 'logo.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('.ctl.XRPictureBox img');

  const { before, xml, after } = await page.evaluate(() => {
    const xml = toRepx(report);
    return { before: report, xml, after: fromRepx(xml).report };
  });
  assert.match(xml, /Expression="\[Cliente\]"/);
  assert.match(xml, /Font="Arial, 14pt, style=Bold"/);
  const line = after.bands.find(b => b.type === 'Detail').controls.find(c => c.type === 'XRLine');
  assert.strictEqual(line.x, 50);
  assert.match(xml, /ControlType="XRTableCell" Name="table3_r1c1" Weight="350" Padding="2,2,0,0,100" Text="Producto"/);
  assert.match(xml, /Name="table3_r2c1" Weight="200"/);
  assert.match(xml, /Name="table3" SizeF="350,50"/);
  assert.match(xml, /Name="table4_r1c3" Weight="100"/);
  assert.match(xml, /PropertyName="Text" Expression="\[Precio\]"/);
  assert.match(xml, /ControlType="XRPictureBox" Name="picturebox5" .*Sizing="ZoomImage" ImageSource="img,iVBOR/);
  const refs = [...xml.matchAll(/Ref="(\d+)"/g)].map(m => +m[1]);
  assert.deepStrictEqual(refs, refs.map((_, i) => i + 1)); // Refs únicos y consecutivos
  assert.deepStrictEqual(after, before);
  assert.deepStrictEqual(errors, []);
  console.log('OK\n' + xml);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });

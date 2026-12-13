# Diseñador REPX

Diseñador visual autónomo en un único archivo HTML (sin dependencias ni proceso de compilación) para crear, abrir y editar informes de **DevExpress XtraReports** en formato XML (`.repx`, versión 24.2+).

## Inicio rápido

Abre [index.html](index.html) directamente en cualquier navegador moderno (doble clic o `file://`). No requiere servidor ni instalación previa.

## Funcionalidades

- **Bandas y estructura**:
  - Bandas estándar (`TopMargin`, `ReportHeader`, `PageHeader`, `Detail`, `PageFooter`, `ReportFooter`, `BottomMargin`).
  - **Grupos multi-nivel** (`GroupHeaderBand` / `GroupFooterBand`) con campos de agrupación, orden (`Ascending`, `Descending`, `None`), `GroupUnion`, `RepeatEveryPage`, `KeepTogether`, `PageBreak`, `PrintAtBottom` y reordenación de niveles.
  - **Sub-informes (`DetailReportBand`)** con sus propias bandas, grupos y `DataMember` anidado.
  - Redimensionamiento de bandas directamente en el lienzo (borde inferior) con sincronización automática de márgenes superior/inferior.
- **Controles**:
  - `XRLabel`, `XRLine` (horizontal, vertical, diagonal, grosor, estilo y color), `XRPanel` (con controles anidados), `XRTable` (anchos de columna arrastrables, fusión horizontal `span` y vertical `RowSpan`, selección directa y formato individual por celda), `XRPictureBox` (imagen incrustada o URL/expresión) y `XRPageInfo` (numeración de páginas, fecha/hora, usuario).
  - Propiedades de formato: fuente, tamaño, negrita, cursiva, alineación, `TextFormatString`, `ForeColor`, `BackColor`, `Borders`, `BorderColor`, `BorderWidth`, `WordWrap`.
  - Expresiones con prefijo `=` (p. ej. `=[Cliente]`, `=sumSum([Precio])`, `=?parametro`), conservación de atributos/elementos `<Summary>` no editados y **preservación no destructiva (`raw`)** de controles no editables (como `XRBarCode` o `XRChart` sin referencias externas desconocidas).
- **Fuentes de datos y parámetros**:
  - **JSON**: carga de archivo de ejemplo con detección de esquema, selección de lista (`DataMember`), modo incrustado o por `ConnectionName`.
  - **SQL Server**: conexión por nombre (`FromAppConfig="true"`, sin contraseñas en el `.repx`), modo tabla o SQL personalizado con detección de columnas del `SELECT` (soporta CTEs, comentarios y literales) y detección de `@parámetros`.
  - **Parámetros del informe**: tipos .NET, multivalor (`MultiValue`), listas fijas (`StaticListLookUpSettings`), listas dinámicas desde otra fuente (`DynamicListLookUpSettings`), filtro del informe (`FilterString`) y propagación automática al renombrar o eliminar parámetros/fuentes.
- **Productividad**:
  - Selección múltiple (`Shift+Clic`) con barra de alineación/distribución y movimiento/duplicado/borrado en bloque.
  - Arrastrar campos desde el panel **Campos** directamente sobre cualquier banda del lienzo.
  - Deshacer / Rehacer (`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`), duplicar (`Ctrl+D`), mover con flechas (`5px`, `Shift` = `1px`), borrar (`Supr`), zoom (`75%`–`150%`), cuadrícula conmutable (`5px`), aviso antes de cerrar con cambios sin guardar.
  - Visor integrado **Ver XML** (con copia al portapapeles) y **Vista previa** con grupos, orden, totales (`sumSum`/`sumCount`/`sumAvg`/`sumMin`/`sumMax`), `TextFormatString`, sub-informes y botón **Imprimir / PDF**.

## Limitaciones conocidas

- Solo admite `.repx` en formato **XML** (los `.repx` antiguos generados como código C# no se pueden abrir).
- Las bandas especiales no soportadas (`SubBand`) y los elementos con referencias externas de `ObjectStorage` no reconocidas se omiten al importar avisando al usuario. Los controles no editables autocontenidos (p. ej. `XRBarCode`) se conservan intactos al guardar.
- Las fuentes de datos que no son JSON ni SQL editable se conservan intactas (`raw`) al guardar, pero no se editan desde la interfaz.
- Los controles no se arrastran entre bandas directamente en el lienzo; usa el selector **Banda** en el panel de propiedades.
- El diseñador no se conecta a SQL Server: los campos de una fuente SQL se detectan desde el `SELECT` o se escriben manualmente.

## Pruebas

- **Pruebas unitarias y de integración (sin dependencias, Node 18+)**:
  ```bash
  npm test
  # o directamente:
  node --test test.js
  ```
- **Pruebas E2E en navegador real (requiere Playwright)**:
  ```bash
  npm install
  npx playwright install chromium
  npm run test:e2e
  ```

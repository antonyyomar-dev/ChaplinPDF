# ChaplinPDF

![ChaplinPDF](assets/logo-original.png)

Plataforma web para **firmar y gestionar documentos PDF** sin subirlos a ningún servidor. Todo se procesa en el navegador; las librerías están incluidas en `vendor/`, así que no se contacta con servicios externos.

## Herramientas

| Herramienta | Qué hace |
| --- | --- |
| **Firmar** | Sube una firma PNG/JPG, elimina el fondo automáticamente, mejora la nitidez y permite cambiar la tinta. Se coloca arrastrando, redimensionando (esquinas, con proporción) y rotando. Incluye **firmar varias páginas** (todas, impares, pares o un rango) con posición y tamaño configurables. |
| **Texto y marca de agua** | Texto libre y marcas CONFIDENCIAL, APROBADO, BORRADOR, COPIA o personalizadas, con tamaño, orientación, transparencia, color, posición y páginas. |
| **Buscar y resaltar** | Busca una palabra o frase (sin distinguir mayúsculas ni tildes) y la marca en todas las páginas: resaltar, subrayar, tachar o recuadro, con colores. |
| **Organizar páginas** | Reordenar arrastrando, rotar y eliminar páginas. |
| **Unir** | Combina varios PDF en uno, con orden configurable. |
| **Dividir** | Por rangos, una página por archivo, o extraer páginas. Varios archivos se descargan en un ZIP. |
| **Numerar páginas** | Formato, posición, tamaño, margen, color, primer número y páginas. |

Además: vista previa antes de descargar, deshacer/rehacer (también de operaciones de páginas), zoom, tema claro/oscuro, indicadores de progreso y mensajes claros de error. Diseño adaptable a computadora, tablet y celular.

## Ejecutar

No requiere instalación ni compilación. Abre `index.html` con doble clic o sirve la carpeta:

```bash
python3 -m http.server 8080   # http://localhost:8080
```

## Estructura

```
index.html        interfaz (inicio con tarjetas + área de trabajo)
styles.css        estilos y temas
js/core.js        estado, visor PDF, historial, ZIP, rangos, componentes comunes
js/overlay.js     capa de elementos (mover/redimensionar/rotar) y exportación con pdf-lib
js/sign.js        procesado y colocación de firmas
js/marks.js       texto, marcas de agua y búsqueda/resaltado
js/pages.js       organizar, unir, dividir y numerar
js/app.js         navegación, vista previa, descarga, atajos y tema
vendor/           pdf.js y pdf-lib (locales) y sus licencias
assets/           logo
```

## Privacidad

- El PDF y la firma nunca salen del navegador y no se guardan (solo se recuerda el tema elegido).
- Al cerrar el documento o la vista previa se liberan los datos en memoria.
- No necesita registro para descargar el resultado.

## Límites conocidos

- Buscar y resaltar funciona en PDF con texto real; en documentos escaneados usa la marca manual.
- Los textos y marcas de agua usan fuentes estándar del PDF (letras latinas, tildes, ñ y símbolos comunes; sin emojis).
- PDF protegidos con contraseña no son compatibles.
- Comprimir PDF no está incluido por ahora.

## Atajos

`Ctrl+Z` deshacer · `Ctrl+Y` rehacer · `Supr` eliminar elemento · flechas mover (con `Shift` más rápido) · `Esc` deseleccionar · `Ctrl+rueda` zoom.


## Sellos y firma modelo

- **Sello o logo propio**: sube tu imagen (PNG/JPG), quita el fondo si quieres y colócala en una o varias páginas con tamaño, giro y opacidad.
- **Sello de texto** personalizable: APROBADO, RECHAZADO, RECIBIDO, PAGADO, URGENTE, ORIGINAL u otro texto, con color, borde, fecha y subtítulo.
- **Firmar todas las páginas** copia la configuración (tamaño, giro y posición) de la firma que ya editaste, sin volver al tamaño original. Desmarca la casilla para usar los controles manuales.

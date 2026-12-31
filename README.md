# Teórico B

Estudio con repetición espaciada para el examen teórico del permiso B. Web: <https://jgomezsa.github.io/conducir/> (también vale abrir `app/index.html`, sin sincronización).
Con una cuenta de Google, el progreso se guarda en una carpeta oculta de Drive que solo ve la app.

- `app/`: la web (estática, sin servidor).
- `data/`: preguntas y su origen ([data/README.md](data/README.md)).
- `tools/build.py`: genera `app/data.js` y `app/img` a partir de `data/`.
- `tools/test/test.js`: prueba de la app en Edge (`deno run -A tools/test/test.js`).

No es una web oficial de la DGT.

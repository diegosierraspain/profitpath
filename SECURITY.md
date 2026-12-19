# Política de Seguridad

ProfitPath es una aplicación 100% cliente (*local-first*): no recoge telemetría, no envía datos a servidores externos ni incluye autenticación o bases de datos en la nube.

## Garantías de seguridad implementadas
- **Arquitectura efímera (0 almacenamiento):** no usa `localStorage`, `sessionStorage`, cookies ni `indexedDB`. Todas las cifras existen exclusivamente en memoria RAM durante la sesión.
- **Content Security Policy (CSP) estricta:** `default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
- **Cero CDNs externos en tiempo de ejecución:** Chart.js y los estilos se empaquetan localmente en `dist/`.
- **Cero `innerHTML`:** todo el DOM dinámico se construye mediante `createElement` y `textContent`.
- **Validación estricta de importaciones JSON:** límite de 100 KB, bloqueo de claves de *prototype pollution* (`__proto__`, `constructor`, `prototype`) y acotación (*clamping*) de valores numéricos.
- **Contenedor Docker endurecido:** usuario sin privilegios (`nginx-unprivileged`), `read_only: true`, `cap_drop: [ALL]` y `no-new-privileges:true`.

## Reportar una vulnerabilidad
Si encuentras un fallo de seguridad, por favor abre un aviso privado (*Private Vulnerability Reporting*) en la pestaña **Security** del repositorio o contacta directamente con los mantenedores antes de divulgarlo públicamente.

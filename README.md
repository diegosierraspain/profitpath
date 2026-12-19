# ProfitPath

> *El camino más rentable para tu dinero.*

Simulador financiero **100% local, privado y multi-dispositivo** para comparar con rigor matemático qué conviene más con tus ahorros: **amortizar hipoteca** (reduciendo plazo o cuota en sistema francés) frente a mantener el dinero en una **cuenta remunerada**, además de analizar el coste real de cancelar **productos vinculados** (seguros y bonificaciones).

> **Privacidad por diseño:** todos los cálculos se ejecutan en tu dispositivo. Sin backend, sin cookies de seguimiento, sin analíticas y sin llamadas a servidores externos ni CDNs.

---

## Características principales

- **Comparativa a 3 bandas en tiempo real:**
  - **Reducir plazo** (mantiene la cuota, acorta el vencimiento y ahorra más intereses).
  - **Reducir cuota** (mantiene el vencimiento y reduce tu desembolso mensual).
  - **Cuenta remunerada** (interés compuesto con conversión exacta **TAE ↔ TIN**).
- **Doble modo de simulación:**
  - *Por número de cuotas* (slider interactivo usando la identidad exacta del sistema francés).
  - *Por importe fijo* (con botones rápidos de importe).
- **Motor fiscal configurable:**
  - Impuesto fijo sobre intereses o **tramos progresivos IRPF España** (19%–30%) año a año.
  - Deducción fiscal por vivienda opcional y 100% configurable (ej. pre-2013: 9.040 € / 15%), integrada de forma coherente en tarjetas, punto de corte, tabla y gráficos.
- **Punto de corte (`O(N)`) y gráficos interactivos:**
  - Calcula hasta qué cuota compensa amortizar frente a ahorrar, con gráficas locales de Chart.js adaptadas al tema claro/oscuro.
- **Optimizador personalizable de productos vinculados:**
  - Añade, edita, activa/desactiva o elimina seguros/bonificaciones y comprueba la penalización exacta individual **y compuesta** al cancelarlos.
- **Escenarios y portabilidad manual (0 almacenamiento):**
  - Ejemplos precargados anónimos (*Estándar*, *Tipo Alto*, *Tramo Final*).
  - **Cero guardado en navegador:** tus cifras viven únicamente en memoria RAM y desaparecen al cerrar la pestaña. Si quieres conservar una simulación, puedes exportar/importar un archivo **JSON** manualmente.
- **Multi-dispositivo y app móvil (PWA):**
  - Responsive (*mobile-first*), soporte `EUR (€)`, `USD ($)`, `GBP (£)`, tema *Sistema / Oscuro / Claro*, vista de impresión/PDF (`@media print`) y botón **Instalar app** (iOS/Android/Desktop) sin tiendas ni descargas de APK.

---

## Arquitectura

- **Frontend:** TypeScript estricto + Vite + Chart.js (empaquetado localmente, *tree-shaken*).
- **Motor puro sin DOM (`src/engine/`):** funciones deterministas verificadas con **Vitest**.
- **Validación estricta sin almacenamiento (`src/state/storage.ts`):** cero `localStorage`/`sessionStorage`/cookies/`indexedDB`; sanitización contra *prototype pollution*, límites numéricos y tope de tamaño en importaciones JSON.
- **Seguridad:** CSP estricta sin `unsafe-inline`, cero `innerHTML` en `src/`, cabeceras de seguridad en Nginx y contenedor Docker sin privilegios.

---

## Uso local (desarrollo)

Requisitos: Node.js `>= 20`.

```bash
npm install
npm run dev
```

Comandos de verificación:

```bash
npm run typecheck   # Validación estricta TypeScript
npm test            # Suite de tests unitarios (Vitest)
npm run build       # Compilación de producción en dist/
npm run preview     # Previsualización local del build
```

---

## Despliegue en cualquier plataforma

### 1. GitHub Pages (gratis y automático)
El repositorio incluye `.github/workflows/pages.yml`. Solo tienes que activar **Settings → Pages → Source: GitHub Actions** y cada push a `main` ejecutará los tests, compilará y publicará la app.

### 2. Cloudflare Pages / Netlify / hosting estático
- **Build command:** `npm run build`
- **Output directory:** `dist`
- La app usa `base: './'`, por lo que funciona tanto en dominio raíz como en subrutas (`/profitpath/`).

### 3. Docker (Synology, Proxmox, VPS o servidor local)
```bash
docker compose up -d --build
```
La app estará disponible en `http://localhost:8080` en un contenedor `nginx-unprivileged` de solo lectura (`read_only: true`, `cap_drop: [ALL]`).

### 4. Instalación como App (PWA)
Abre la URL desplegada en Safari (iOS), Chrome (Android) o navegador de escritorio y selecciona **Añadir a pantalla de inicio / Instalar app**. Funciona también sin conexión.

---

## Aviso legal

ProfitPath se distribuye bajo licencia [MIT](./LICENSE) con fines exclusivamente educativos e informativos. No constituye asesoramiento financiero, hipotecario ni fiscal. Verifica siempre las condiciones exactas de tu escritura o con un profesional antes de tomar decisiones económicas.

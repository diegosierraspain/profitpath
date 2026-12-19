# ProfitPath

> *El camino más rentable para tu dinero.*

Simulador financiero **100% local, privado y multi-dispositivo** para comparar con rigor matemático qué conviene más con tus ahorros: **amortizar hipoteca** (reduciendo plazo o cuota en sistema francés) frente a mantener el dinero en una **cuenta remunerada**, además de analizar el coste real de cancelar **productos vinculados** (seguros y bonificaciones).

> **Privacidad por diseño:** todos los cálculos se ejecutan en tu dispositivo. Sin backend, sin cookies de seguimiento, sin analíticas y sin llamadas a servidores externos ni CDNs.

---

## Características principales

- **Doble modo de uso (`Modo Rápido` | `Modo Experto`):**
  - **Modo Rápido:** 4 sliders táctiles sincronizados con entrada numérica (*capital, interés TIN, años restantes, dinero disponible*) + selector de destino en 1 toque.
  - **Modo Experto:** control total de meses exactos, cuota manual, comisión de amortización, `TAE ↔ TIN`, tramos progresivos IRPF (19%–30%), deducción fiscal opcional, escenarios de bolsa, tabla cuota a cuota y optimizador de productos vinculados.
- **4 alternativas comparables con fiscalidad real y avisos honestos:**
  - **Parado en el banco (0 %)** — muestra el coste de oportunidad de no mover el dinero.
  - **Cuenta remunerada** — tributación anual/periódica IRPF (con aviso explícito de declaración anual a Hacienda).
  - **MSCI World (~7 % hist.)** y **S&P 500 (~8,5 % hist.)** — escenarios *Conservador / Histórico / Optimista*, **diferimiento fiscal real** (compone en bruto y tributa al reembolso final) y aviso claro de riesgo y volatilidad de renta variable.
- **Comparativa a 3 bandas en tiempo real:**
  - **Reducir plazo** (ahorro seguro, acorta vencimiento).
  - **Reducir cuota** (ahorro seguro, alivio mensual).
  - **Alternativa seleccionada** (compuesto neto con impuestos aplicados según corresponda).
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

# ProfitPath

> *El camino más rentable para tu dinero.*

Simulador financiero **local, privado y multi-dispositivo** para comparar qué conviene más con tus ahorros: **amortizar hipoteca** (fija o variable con *Euríbor + Diferencial*, reduciendo plazo o cuota en sistema francés) frente a **cuenta remunerada**, **bolsa indexada** o un **reparto mixto**, además de revisar el ahorro real de tus **seguros vinculados**.

> **Privacidad por diseño:** todos los cálculos (incluida la generación del informe PDF) se ejecutan en tu dispositivo. Sin backend, sin cookies de seguimiento, sin analíticas y sin llamadas a servidores externos ni CDNs.

---

## Características principales (v3.0)

- **Doble experiencia (`Guiado` | `Completo`) con diseño Apple Liquid Glass (claro y oscuro):**
  - **Modo Guiado (1 pregunta por pantalla):** pensado para móvil y cualquier edad, con botones grandes, iconos claros, controles circulares `−`/`+`, navegación inferior flotante y **chips de «Reafinar»** desde el resultado para corregir cualquier dato en 1 toque.
  - **Modo Completo (escritorio y usuarios avanzados):** panel visual con sliders, `TAE ↔ TIN`, cuota manual, tramos progresivos IRPF (19%–30%), deducción fiscal opcional, **punto de corte (`O(N)`)**, gráficos y tabla cuota a cuota.
- **Hipoteca Fija o Variable:**
  - En modo **Variable**, ajusta **Euríbor + Diferencial** por separado y obtén al instante el tipo efectivo aplicado.
- **5 destinos comparables con fiscalidad real:**
  - **En la cuenta (0 %)** — coste de oportunidad frente a la inflación.
  - **Cuenta remunerada** — tributación anual IRPF (con aviso de declaración anual a Hacienda).
  - **MSCI World** y **S&P 500** — escenarios *Conservador / Histórico / Optimista*, diferimiento fiscal real y aviso de riesgo de renta variable.
  - **Mixto (Remunerada + Bolsa)** — barra visual interactiva para repartir tu capital en dos cestas y ver el retorno combinado y desglosado.
- **Optimizador individual de seguros vinculados:**
  - Paso Sí/No y tarjetas individuales (Vida, Hogar, Alarma, etc.) con comparativa Banco vs. Externo, subida de TIN y penalización conjunta exacta.
- **Informe PDF descargable al instante:**
  - Botón **Descargar PDF** al final del resultado que genera un A4 limpio en tu dispositivo con veredicto, comparativa a 3 bandas, **gráfico incrustado**, seguros activos y avisos legales.
- **Portabilidad JSON y PWA instalable:**
  - Exportación/importación manual de escenarios JSON (compatible con v2.2), soporte `EUR (€)`, `USD ($)`, `GBP (£)` e instalable como app en iOS, Android y escritorio.

---

## Arquitectura

- **Frontend:** TypeScript estricto + Vite + Chart.js (empaquetado localmente, *tree-shaken*).
- **Motor puro sin DOM (`src/engine/`):** funciones deterministas verificadas con **Vitest**.
- **PDF nativo sin dependencias (`src/ui/pdf.ts`):** generador binario PDF 1.4 con *WinAnsiEncoding* y gráficos JPEG incrustados en cliente.
- **Validación estricta sin almacenamiento (`src/state/storage.ts`):** cero `localStorage`/`sessionStorage`/cookies/`indexedDB`; sanitización contra *prototype pollution*, límites numéricos y tope de tamaño en JSON.
- **Seguridad:** CSP estricta sin `unsafe-inline`, cero `innerHTML` en `src/`, cabeceras de seguridad en Nginx y contenedor Docker sin privilegios.

---

## Uso local (desarrollo)

Requisitos: Node.js `>= 22.12`.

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

## Despliegue

- **GitHub Pages:** workflows `.github/workflows/ci.yml` y `.github/workflows/pages.yml` con auditoría completa de dependencias (`npm audit --audit-level=high`), tests y despliegue automático desde `main`.
- **Cloudflare Pages / Netlify / hosting estático:** Build `npm run build` · Output `dist` (`base: './'`).
- **Docker:** `docker compose up -d --build` (`nginx-unprivileged`, `read_only: true`, `cap_drop: [ALL]`).
- **PWA móvil:** desde Safari (iOS) o Chrome (Android), selecciona *Añadir a pantalla de inicio / Instalar app*.

---

## Aviso legal

ProfitPath se distribuye bajo licencia [MIT](./LICENSE) con fines exclusivamente educativos e informativos. No constituye asesoramiento financiero, hipotecario ni fiscal. Verifica siempre las condiciones de tu escritura o con un profesional antes de tomar decisiones económicas.

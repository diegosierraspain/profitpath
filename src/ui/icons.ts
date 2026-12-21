export type IconName =
  | 'lock'
  | 'wave'
  | 'home'
  | 'wallet'
  | 'bank'
  | 'piggy'
  | 'trendUp'
  | 'split'
  | 'shield'
  | 'heart'
  | 'sparkles'
  | 'sliders'
  | 'chevronLeft'
  | 'chevronRight'
  | 'check'
  | 'edit'
  | 'plus'
  | 'trash'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'info'
  | 'alert'
  | 'download'
  | 'upload'
  | 'printer'
  | 'phone'
  | 'percent'
  | 'calendar'
  | 'reset';

const SVG_NS = 'http://www.w3.org/2000/svg';

type ShapeDef =
  | ['path', string]
  | ['circle', string, string, string]
  | ['rect', string, string, string, string, string]
  | ['line', string, string, string, string]
  | ['polyline', string];

const ICON_SHAPES: Record<IconName, ShapeDef[]> = {
  lock: [
    ['rect', '5', '11', '14', '10', '3'],
    ['path', 'M8 11V7.5a4 4 0 0 1 8 0V11'],
    ['circle', '12', '16', '1'],
  ],
  wave: [
    ['path', 'M2 12c2.2-4.5 4.3-4.5 6.5 0s4.3 4.5 6.5 0 4.3-4.5 7-2'],
    ['path', 'M2 17.5c2.2-2.2 4.3-2.2 6.5 0s4.3 2.2 6.5 0 4.3-2.2 7-1'],
  ],
  home: [
    ['path', 'M3 10.6 12 3l9 7.6'],
    ['path', 'M5.5 9.8V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.8'],
    ['path', 'M9.5 21v-6a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6'],
  ],
  wallet: [
    ['rect', '3', '6', '18', '13', '3'],
    ['path', 'M3 10h18'],
    ['circle', '16.5', '14.5', '1.1'],
  ],
  bank: [
    ['path', 'M3 9.5 12 4l9 5.5'],
    ['path', 'M4 19.5h16'],
    ['path', 'M6 10v9.5'],
    ['path', 'M10 10v9.5'],
    ['path', 'M14 10v9.5'],
    ['path', 'M18 10v9.5'],
  ],
  piggy: [
    ['path', 'M19 10.5c0-3-2.8-5.5-6.5-5.5-2.6 0-4.9 1.2-6 3H5a2 2 0 0 0-2 2v1.5a2 2 0 0 0 2 2h.6c.6 1.5 1.7 2.8 3.2 3.5V19a1 1 0 0 0 1 1h1.5a1 1 0 0 0 1-1v-.7h2.4v.7a1 1 0 0 0 1 1h1.5a1 1 0 0 0 1-1v-2.2c1.1-1 1.8-2.4 1.8-4'],
    ['path', 'M19 11h1.5a1 1 0 0 0 .5-.1'],
    ['circle', '8.2', '10.6', '0.8'],
    ['path', 'M11 7.6h3'],
  ],
  trendUp: [
    ['polyline', '3 17 9 11 13.5 15.5 21 7'],
    ['polyline', '15.5 7 21 7 21 12.5'],
  ],
  split: [
    ['path', 'M12 4v16'],
    ['rect', '3', '7', '6.5', '10', '2.5'],
    ['rect', '14.5', '5', '6.5', '14', '2.5'],
  ],
  shield: [
    ['path', 'M12 3 4.5 6.2v5.4c0 4.6 3.2 8.2 7.5 9.4 4.3-1.2 7.5-4.8 7.5-9.4V6.2L12 3Z'],
    ['polyline', '8.8 12.2 11 14.4 15.4 9.8'],
  ],
  heart: [
    ['path', 'M12 20s-7-4.6-8.6-8.8C2.1 7.7 4.4 4.5 7.8 4.5c1.8 0 3.3 1 4.2 2.4.9-1.4 2.4-2.4 4.2-2.4 3.4 0 5.7 3.2 4.4 6.7C19 15.4 12 20 12 20Z'],
  ],
  sparkles: [
    ['path', 'M12 3.5 13.7 8.8 19 10.5l-5.3 1.7L12 17.5l-1.7-5.3L5 10.5l5.3-1.7L12 3.5Z'],
    ['path', 'M19 3.5v3'],
    ['path', 'M17.5 5h3'],
  ],
  sliders: [
    ['line', '4', '7', '20', '7'],
    ['line', '4', '12', '20', '12'],
    ['line', '4', '17', '20', '17'],
    ['circle', '9', '7', '2'],
    ['circle', '15', '12', '2'],
    ['circle', '10', '17', '2'],
  ],
  chevronLeft: [['polyline', '15 6 9 12 15 18']],
  chevronRight: [['polyline', '9 6 15 12 9 18']],
  check: [['polyline', '5 12.5 10 17.5 19 7.5']],
  edit: [
    ['path', 'M4 20h4l10.2-10.2a2.1 2.1 0 0 0 0-3l-1-1a2.1 2.1 0 0 0-3 0L4 16v4Z'],
    ['path', 'M13.5 6.5 17.5 10.5'],
  ],
  plus: [
    ['line', '12', '5', '12', '19'],
    ['line', '5', '12', '19', '12'],
  ],
  trash: [
    ['path', 'M4 7h16'],
    ['path', 'M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2'],
    ['path', 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12'],
  ],
  sun: [
    ['circle', '12', '12', '4'],
    ['path', 'M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6'],
  ],
  moon: [['path', 'M20 14.8A8.3 8.3 0 0 1 9.2 4a8.5 8.5 0 1 0 10.8 10.8Z']],
  monitor: [
    ['rect', '3', '4', '18', '12.5', '2.5'],
    ['path', 'M8.5 20h7'],
    ['path', 'M12 16.5V20'],
  ],
  info: [
    ['circle', '12', '12', '9'],
    ['line', '12', '11', '12', '16'],
    ['circle', '12', '7.8', '0.6'],
  ],
  alert: [
    ['path', 'M12 3.8 2.8 19.5a1.2 1.2 0 0 0 1 1.8h16.4a1.2 1.2 0 0 0 1-1.8L12 3.8Z'],
    ['line', '12', '9.5', '12', '14'],
    ['circle', '12', '17.2', '0.6'],
  ],
  download: [
    ['path', 'M12 4v11'],
    ['polyline', '7.5 10.5 12 15 16.5 10.5'],
    ['path', 'M5 19.5h14'],
  ],
  upload: [
    ['path', 'M12 15V4'],
    ['polyline', '7.5 8.5 12 4 16.5 8.5'],
    ['path', 'M5 19.5h14'],
  ],
  printer: [
    ['path', 'M7 9V4h10v5'],
    ['rect', '4', '9', '16', '7', '2'],
    ['rect', '7', '14', '10', '6', '1'],
  ],
  phone: [
    ['rect', '6.5', '2.5', '11', '19', '2.5'],
    ['line', '10', '18.5', '14', '18.5'],
  ],
  percent: [
    ['line', '19', '5', '5', '19'],
    ['circle', '7', '7', '2.3'],
    ['circle', '17', '17', '2.3'],
  ],
  calendar: [
    ['rect', '3.5', '5', '17', '15.5', '3'],
    ['line', '3.5', '10', '20.5', '10'],
    ['line', '8.5', '3', '8.5', '6.5'],
    ['line', '15.5', '3', '15.5', '6.5'],
  ],
  reset: [
    ['path', 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9'],
    ['polyline', '4.5 4.5 4.5 9 9 9'],
  ],
};

/**
 * Create a clean SF-Symbol-inspired inline SVG icon strictly using DOM APIs
 * (zero HTML string injection, 100% CSP compliant).
 */
export function iconEl(name: IconName, className = 'ui-icon'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.85');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) {
    svg.setAttribute('class', className);
  }

  for (const shape of ICON_SHAPES[name]) {
    if (shape[0] === 'path') {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', shape[1]);
      svg.appendChild(p);
    } else if (shape[0] === 'circle') {
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', shape[1]);
      c.setAttribute('cy', shape[2]);
      c.setAttribute('r', shape[3]);
      svg.appendChild(c);
    } else if (shape[0] === 'rect') {
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('x', shape[1]);
      r.setAttribute('y', shape[2]);
      r.setAttribute('width', shape[3]);
      r.setAttribute('height', shape[4]);
      r.setAttribute('rx', shape[5]);
      svg.appendChild(r);
    } else if (shape[0] === 'line') {
      const l = document.createElementNS(SVG_NS, 'line');
      l.setAttribute('x1', shape[1]);
      l.setAttribute('y1', shape[2]);
      l.setAttribute('x2', shape[3]);
      l.setAttribute('y2', shape[4]);
      svg.appendChild(l);
    } else if (shape[0] === 'polyline') {
      const pl = document.createElementNS(SVG_NS, 'polyline');
      pl.setAttribute('points', shape[1]);
      svg.appendChild(pl);
    }
  }

  return svg;
}

/**
 * Hydrate all `[data-icon="name"]` placeholders in the document safely.
 */
export function hydrateIcons(): void {
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach((slot) => {
    const raw = slot.dataset.icon as IconName | undefined;
    if (!raw || !(raw in ICON_SHAPES)) return;
    while (slot.firstChild) slot.removeChild(slot.firstChild);
    slot.appendChild(iconEl(raw, slot.dataset.iconClass || 'ui-icon'));
  });
}

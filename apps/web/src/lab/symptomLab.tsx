/**
 * Dev harness for the Symptom Atlas (`/symptom-lab.html` on the dev server). Mounts the component in
 * frames the size of the consultation tab. Query: ?w=480&h=640&mode=practice|exam&ask=0&disabled=1
 * A single frame is shown when `w` is given; otherwise 420, 480 and 560 side by side.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '../styles/app.css';
import '../styles/ui.css';
import '../styles/glass.css';
import { SymptomAtlas, type AnatomicalRegionId } from '../features/symptoms';

const params = new URLSearchParams(location.search);
const widths = params.get('w') ? [Number(params.get('w'))] : [420, 480, 560];
const height = Number(params.get('h') ?? 640);
const mode = params.get('mode') === 'exam' ? 'exam' : 'practice';
const EXAMINABLE: readonly AnatomicalRegionId[] = ['head', 'neck', 'thorax', 'abdomen', 'hand-left', 'hand-right'];

function Lab() {
  const [log, setLog] = useState<string[]>([]);
  const push = (line: string) => setLog((prev) => [...prev, line]);
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {widths.map((width) => (
          <div
            key={width}
            data-testid={`lab-frame-${width}`}
            className="glass glass--thick"
            style={{ width, height, display: 'flex', flexDirection: 'column', borderRadius: 20, overflow: 'hidden', background: 'rgb(255 255 255 / 86%)', border: '1px solid var(--border)' }}
          >
            <SymptomAtlas
              storageKey={`lab-${width}`}
              mode={mode}
              disabled={params.get('disabled') === '1'}
              examinableRegions={EXAMINABLE}
              onAsk={params.get('ask') === '0' ? undefined : (question) => push(`ask: ${question}`)}
              onExamine={(region) => {
                push(`examine: ${region}`);
                return true;
              }}
            />
          </div>
        ))}
      </div>
      <pre data-testid="lab-log" style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap' }}>
        {log.join('\n')}
      </pre>
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Lab />
    </StrictMode>,
  );
}

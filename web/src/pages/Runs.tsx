import { useMemo, useState } from 'react';
import { api } from '../api';
import { useAsync } from '../lib/hooks';
import { Input, Loading, PageHeader, Select } from '../components/ui';
import { RunTable } from '../components/runs';

export default function Runs() {
  const runs = useAsync(() => api.runs(), []);
  const [q, setQ] = useState('');
  const [suite, setSuite] = useState('');
  const suites = useMemo(() => [...new Map((runs.data ?? []).map((r) => [r.suiteId, r.suiteName ?? r.suiteId])).entries()], [runs.data]);
  const list = (runs.data ?? []).filter((r) => (!suite || r.suiteId === suite) && (!q || r.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace / Runs"
        title="Runs"
        subtitle={<>Every eval run, newest first. Each run is a full matrix of models × {`{same prompt, shadow prompt}`} × cases.</>}
        actions={
          <>
            <div className="w-56">
            <Select value={suite} onChange={(e) => setSuite(e.target.value)}>
              <option value="">All suites</option>
              {suites.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
            </div>
            <div className="w-56">
              <Input placeholder="Search runs…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </>
        }
      />
      {runs.data ? <RunTable runs={list} onChange={runs.reload} /> : <Loading />}
    </div>
  );
}

import { useState } from 'react';
import { ArrowUpRight, Braces, FileText, Plus, Tags } from 'lucide-react';
import type { TaskType } from '../../../shared/types';
import { api } from '../api';
import { useApp, useAsync } from '../lib/hooks';
import { ago } from '../lib/format';
import { go, href } from '../lib/router';
import { Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Select, TextArea } from '../components/ui';

const TASK_ICON = { classification: Tags, extraction: Braces, freeform: FileText };

export default function Suites() {
  const suites = useAsync(() => api.suites(), []);
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workspace / Suites"
        title="Suites"
        subtitle="A suite is one task: a canonical prompt, the model it was tuned on, and test cases."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
            New suite
          </Button>
        }
      />
      {!suites.data ? (
        <Loading />
      ) : suites.data.length === 0 ? (
        <Empty title="No suites" action={<Button onClick={() => setOpen(true)}>Create a suite</Button>}>
          Create one, or reset the demo data from the Overview page.
        </Empty>
      ) : (
        <div className="border-t border-line">
          {suites.data.map((s, i) => {
            const Icon = TASK_ICON[s.taskType];
            return (
              <a key={s.id} href={href({ name: 'suite', id: s.id })} className="group grid grid-cols-[40px_1fr_auto] items-start gap-5 border-b border-line px-1 py-5 transition-colors hover:bg-surface-2/60">
                <span className="pt-1 font-mono text-[11px] text-faint num">{String(i + 1).padStart(2, '0')}</span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <Icon className="size-4 text-muted" strokeWidth={1.6} />
                    <span className="text-[19px] tracking-[-0.015em]">{s.name}</span>
                    <Badge>{s.taskType}</Badge>
                  </div>
                  <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-muted">{s.description}</p>
                </div>
                <div className="flex items-center gap-6 pt-1 font-mono text-[11px] text-muted">
                  <span className="num">
                    <span className="text-fg">{s.caseCount}</span> cases
                  </span>
                  <span className="num">
                    <span className="text-fg">{s.runCount}</span> runs
                  </span>
                  <span className="w-24 text-right text-faint">{ago(s.updatedAt)}</span>
                  <ArrowUpRight className="size-4 text-faint transition-colors group-hover:text-fg" />
                </div>
              </a>
            );
          })}
        </div>
      )}
      <NewSuiteModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

function NewSuiteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { models, toast } = useApp();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [taskType, setTaskType] = useState<TaskType>('classification');
  const [labels, setLabels] = useState('positive, negative');
  const [fields, setFields] = useState('name, date, amount');
  const [ref, setRef] = useState('');
  const [system, setSystem] = useState('You are a careful assistant.');
  const [user, setUser] = useState('Classify the following text.\n\n{{text}}');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const s = await api.createSuite({
        name,
        description,
        taskType,
        labels: taskType === 'classification' ? labels.split(',').map((x) => x.trim()).filter(Boolean) : [],
        fields: taskType === 'extraction' ? fields.split(',').map((x) => x.trim()).filter(Boolean) : [],
        systemPrompt: system,
        userTemplate: user,
        referenceModelId: ref || models.find((m) => m.enabled)?.id,
        passThreshold: 0.45,
      });
      toast('Suite created — add cases next');
      onClose();
      go({ name: 'suite', id: s.id, tab: 'cases' });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New suite"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!name || !user} onClick={create}>
            Create suite
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Refund intent classifier" autoFocus />
          </Field>
          <Field label="Task type">
            <Select value={taskType} onChange={(e) => setTaskType(e.target.value as TaskType)}>
              <option value="classification">Classification (one label)</option>
              <option value="extraction">Extraction (JSON fields)</option>
              <option value="freeform">Free-form text (ROUGE-L)</option>
            </Select>
          </Field>
        </div>
        <Field label="Description" hint="optional">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {taskType === 'classification' && (
          <Field label="Allowed labels" hint="comma separated">
            <Input value={labels} onChange={(e) => setLabels(e.target.value)} />
          </Field>
        )}
        {taskType === 'extraction' && (
          <Field label="JSON fields" hint="comma separated">
            <Input value={fields} onChange={(e) => setFields(e.target.value)} />
          </Field>
        )}
        <Field label="Reference model" hint="the model this prompt was tuned on">
          <Select value={ref} onChange={(e) => setRef(e.target.value)}>
            <option value="">Choose…</option>
            {models
              .filter((m) => m.enabled)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} {m.provider === 'simulated' ? '(simulated)' : `· ${m.provider}`}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Canonical system prompt">
          <TextArea value={system} onChange={(e) => setSystem(e.target.value)} rows={4} />
        </Field>
        <Field label="Canonical user template" hint="use {{variable}} placeholders">
          <TextArea value={user} onChange={(e) => setUser(e.target.value)} rows={5} />
        </Field>
      </div>
    </Modal>
  );
}

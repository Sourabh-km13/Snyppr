import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Pencil } from 'lucide-react';
import { deleteCopilotProfile, exportCopilotProfile, type CopilotProfile, type CopilotQuestionnaire } from '../../../api/copilot';
import { Button } from '../../../components/workspace-ui/button';
import { DialogHeading, WorkspaceDialog } from '../../../components/workspace-ui/dialog';
import { activeSections } from './onboarding-flow';
import { CopilotAvatar } from '../chat/CopilotAvatar';

export function CopilotDeleteDialog({ open, title, description, onOpenChange, remove }: {
  open: boolean; title: string; description: string; onOpenChange: (open: boolean) => void;
  remove: (signal: AbortSignal) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function confirm() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      await remove(controller.signal);
      if (!controller.signal.aborted) onOpenChange(false);
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not delete the saved data. Try again.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <WorkspaceDialog open={open} onOpenChange={next => { setError(''); onOpenChange(next); }} busy={busy} className="copilot-dialog">
    <DialogHeading title={title} description={description} busy={busy} />
    {error && <p className="copilot-error" role="status">{error}</p>}
    <div className="copilot-dialog-actions">
      <Button type="button" variant="outline" data-dialog-initial="preferred" disabled={busy} onClick={() => { setError(''); onOpenChange(false); }}>Cancel</Button>
      <Button type="button" variant="destructive" loading={busy} onClick={() => void confirm()}>Delete</Button>
    </div>
  </WorkspaceDialog>;
}

export function CopilotProfileView({ profile, questionnaire, onDeleted }: {
  profile: CopilotProfile; questionnaire: CopilotQuestionnaire; onDeleted: () => void;
}) {
  const [dialog, setDialog] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setExporting(true);
    setError('');
    try {
      const data = await exportCopilotProfile(controller.signal);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'snyprr-copilot-data.json';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not download your Co-pilot data.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setExporting(false);
    }
  }

  const sections = activeSections(questionnaire.sections, profile.answers).filter(section => section.id !== 'eligibility'
    && section.questions.some(question => profile.answers[question.id]?.length));
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(profile.updatedAt));

  return <div className="copilot-profile-grid">
    <aside className="copilot-profile-tools copilot-panel">
      <h2>Your profile controls</h2>
      <p>Updated {date}</p>
      <Button asChild><Link to="?view=edit"><Pencil aria-hidden="true" /> Edit preferences</Link></Button>
      <Button type="button" variant="outline" loading={exporting} onClick={() => void download()}><Download aria-hidden="true" /> Download data</Button>
      <Button type="button" variant="ghost" className="copilot-delete-button" onClick={() => setDialog(true)}>Delete profile</Button>
      {error && <p className="copilot-error" role="status">{error}</p>}
    </aside>
    <div className="copilot-profile-content">
      {profile.noteStatus !== 'disabled' && <section className="copilot-panel copilot-profile-section" aria-labelledby="copilot-note-title">
        <h2 id="copilot-note-title">Mentor note</h2>
        {profile.noteStatus === 'ready' ? <ul>{profile.noteObservations?.map(fact => <li key={fact.field}>{fact.text}</li>)}</ul>
          : profile.noteStatus === 'pending' && questionnaire.notesEnabled
            ? <div className="copilot-profile-note-progress"><CopilotAvatar phase="profile" /><p role="status">Updating your profile…</p></div>
            : <p role="status">Your note is unavailable. You can save your profile again to request a new one.</p>}
      </section>}
      {sections.map(section => <section key={section.id} className="copilot-panel copilot-profile-section" aria-labelledby={`profile-${section.id}`}>
        <h2 id={`profile-${section.id}`}>{section.title}</h2>
        <dl>{section.questions.flatMap(question => {
          const value = profile.answers[question.id];
          if (!value) return [];
          const labels = question.kind === 'text' ? value : question.options.filter(option => Array.isArray(value)
            ? value.includes(option.value) : option.value === value).map(option => option.label).join(', ');
          return [<div key={question.id}><dt>{question.label}</dt><dd>{labels}</dd></div>];
        })}</dl>
      </section>)}
    </div>
    <CopilotDeleteDialog open={dialog} onOpenChange={setDialog} title="Delete your Co-pilot profile?"
      description="This deletes your setup answers, chats, journal, and coaching preferences. You’ll need to complete setup again to use chat."
      remove={async signal => { await deleteCopilotProfile(profile.revision, signal); onDeleted(); }} />
  </div>;
}

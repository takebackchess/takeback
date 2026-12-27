'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button, buttonClass } from '@/components/ui';
import { COL_HEAD, ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import { Section } from '@/components/settings/Section';
import { GroupHead, Row } from '@/components/settings/Entry';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { MsgKey } from '@/lib/i18n/t';
import { queue } from '@/lib/analysis/queue';
import { applyBoard, applyCoords, applyTheme, getBoard, getCoords, getTheme } from '@/lib/settings';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';
import { backupCounts, backupTables, backupFileName, BackupError, exportBackup, gamesAtRisk, keepStorage, LAST_BACKUP_KEY, MAX_BACKUP_BYTES, parseBackup, restoreBackup, storedDate, type Backup } from '@/lib/backup';
import { getSession } from '@/components/settings/AccountPanel';
import { everSynced, LAST_SYNC_KEY, readSyncResult, syncHold } from '@/lib/sync';
import { db } from '@/lib/db';

type Pending = { backup: Backup; rows: { name: string; now: number; file: number }[] };
type Safety = { kept: boolean | null; backup: string | null; sync: string | null; games: number; nudge: boolean };

export default function BackupPanel() {
  const t = useT();
  const fmt = useFormat();
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState(false); // an account's copy will be merged into what a restore brings
  const input = useRef<HTMLInputElement>(null);
  const [safe, setSafe] = useState<Safety | null>(null);
  const hintId = useId();

  useEffect(() => {
    void (async () => {
      const kept = await keepStorage().catch(() => null); // opening settings asks again if not yet kept
      const backup = storedDate(LAST_BACKUP_KEY), sync = storedDate(LAST_SYNC_KEY);
      const latest = Math.max(Date.parse(backup ?? '') || 0, readSyncResult()?.left ? 0 : Date.parse(sync ?? '') || 0); // a full sync leaves the oldest games out
      const [games, risk] = await Promise.all([db.games.count().catch(() => 0), gamesAtRisk(latest, Date.now()).catch(() => 0)]);
      setSafe({ kept, backup, sync, games, nudge: risk > 0 });
    })();
  }, []);

  async function download() {
    setMessage('');
    try {
      const blob = new Blob([JSON.stringify(await exportBackup())], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: backupFileName() });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      const at = new Date().toISOString();
      try { localStorage.setItem(LAST_BACKUP_KEY, at); } catch { /* storage blocked */ }
      setSafe((x) => (x ? { ...x, backup: at, nudge: false } : x));
      setMessage(t('settings.backup.downloaded'));
    } catch {
      setMessage(t('settings.backup.exportFailed'));
    }
  }

  async function choose(file: File | undefined) {
    setPending(null);
    setMessage('');
    if (!file) return;
    // no answer, on a device that has synced: said all the same, before one comes
    setAccount(everSynced());
    void getSession().then((s) => setAccount(s.user ? !['other', 'off'].includes(syncHold(s.user.id) ?? '') : !!s.unknown && everSynced()));
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new BackupError('size');
      const backup = parseBackup(await file.text());
      const now = await Promise.all(backupTables().map((tb) => tb.count()));
      setPending({ backup, rows: backupCounts(backup).map(([name, n], i) => ({ name, now: now[i], file: n })) });
    } catch (e) {
      const p = e instanceof BackupError ? e.problem : 'json';
      setMessage(t(p === 'size' ? 'settings.backup.tooBig' : p === 'version' ? 'settings.backup.otherVersion' : 'settings.backup.notBackup'));
      if (input.current) input.current.value = '';
    }
  }

  async function restore() {
    if (!pending) return;
    setBusy(true);
    try {
      await restoreBackup(pending.backup);
      applyTheme(await getTheme());
      applyBoard(await getBoard());
      applyCoords(await getCoords());
      window.dispatchEvent(new Event(PREFS_EVENT)); // the restored level, tips and jokes
      void queue.start(); // restored games may still be waiting for analysis
      setMessage(t('settings.backup.restored'));
    } catch {
      setMessage(t('settings.backup.restoreFailed'));
    } finally {
      setBusy(false);
      setPending(null);
      if (input.current) input.current.value = '';
    }
  }

  function cancel() {
    setPending(null);
    setMessage(t('settings.backup.unchanged'));
    if (input.current) input.current.value = '';
  }

  return (
    <Section aria-labelledby="backup-h">
      <GroupHead id="backup-h">{t('settings.backup.title')}</GroupHead>
      <Row label={t('settings.backup.row.save')} note={<>
        <p>{t('settings.backup.intro')}</p>
        {safe?.nudge && <p className="font-bold text-ink">{t('settings.backup.nudge', { count: safe.games })}</p>}
      </>}>
        <Button variant="secondary" onClick={() => void download()}>{t('settings.backup.download')}</Button>
      </Row>
      <Row label={t('settings.backup.row.restore')} note={<>
        <p id={hintId}>{t('settings.backup.restoreHint')}</p>
        <p role="status" className="font-bold text-ink">{message}</p>
      </>}>
        {/* A button-styled label over a visually hidden file input: the input keeps focus, the keyboard (Space or
            Enter opens the picker) and its name for screen readers; the label shows the focus ring. */}
        <label className={buttonClass('secondary', 'cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink')}>
          {t('settings.backup.restore')}
          <input ref={input} type="file" accept="application/json,.json" aria-describedby={hintId} className="sr-only"
            onChange={(e) => void choose(e.target.files?.[0])} />
        </label>
        {pending && (
          <div className="mt-4 space-y-3">
            <p className="font-bold">
              {t('settings.backup.confirmIntro', { date: fmt.date(new Date(pending.backup.exportedAt), { dateStyle: 'long' }) })}
            </p>
            <Sheet>
              <caption className="sr-only">{t('settings.backup.tableCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col" className={`${COL_HEAD} text-start`}>{t('settings.backup.what')}</th>
                  <th scope="col" className={`${COL_HEAD} text-end`}>{t('settings.backup.now')}</th>
                  <th scope="col" className={`${COL_HEAD} text-end`}>{t('settings.backup.file')}</th>
                </tr>
              </thead>
              <tbody>
                {pending.rows.filter((r) => r.now || r.file).map((r) => (
                  <tr key={r.name} className={ROW_CELLS}>
                    <th scope="row" className="py-1.5 pe-2 text-start font-normal">{t(`settings.table.${r.name}` as MsgKey)}</th>
                    <td className={`${ROW_FIGURE} text-end`}>{fmt.number(r.now)}</td>
                    <td className={`${ROW_FIGURE} text-end`}>{fmt.number(r.file)}</td>
                  </tr>
                ))}
              </tbody>
            </Sheet>
            {account && <p data-testid="restore-synced" className="font-bold">{t('settings.backup.synced', { button: t('account.delete') })}</p>}
            <div className="flex flex-wrap gap-3">
              <Button variant="primary" disabled={busy} onClick={() => void restore()}>{t('settings.backup.confirm')}</Button>
              <Button disabled={busy} onClick={cancel}>{t('settings.backup.cancel')}</Button>
            </div>
          </div>
        )}
      </Row>
      {safe && (
        <Row label={t('settings.backup.row.state')}>
          <div className="space-y-1" data-testid="backup-safety">
            {safe.kept !== null && <p>{t(safe.kept ? 'settings.backup.kept' : 'settings.backup.notKept')}</p>}
            <p>{safe.backup ? t('settings.backup.last', { when: fmt.day(Date.parse(safe.backup)) }) : t('settings.backup.lastNever')}</p>
            <p>{safe.sync ? t('settings.backup.lastSync', { when: fmt.day(Date.parse(safe.sync)) }) : t('settings.backup.lastSyncNever')}</p>
          </div>
        </Row>
      )}
    </Section>
  );
}

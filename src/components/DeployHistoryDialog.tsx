/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useState } from 'react';
import { Clock, RotateCcw, UploadCloud, X } from 'lucide-react';
import { DeploySnapshot } from '../utils/deployHistory';

interface DeployHistoryDialogProps {
  isOpen: boolean;
  history: DeploySnapshot[];
  onClose: () => void;
  onRestore: (snapshot: DeploySnapshot) => void;
  onRedeploy: (snapshot: DeploySnapshot) => Promise<void>;
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

export const DeployHistoryDialog: React.FC<DeployHistoryDialogProps> = ({
  isOpen,
  history,
  onClose,
  onRestore,
  onRedeploy,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  if (!isOpen) return null;

  const redeploy = async (snapshot: DeploySnapshot) => {
    setBusyId(snapshot.id);
    try {
      await onRedeploy(snapshot);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-blue-600" />
              Deployment history
            </h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              Local snapshots of successful deployments. Redeploying creates a new Flowable version from the snapshot.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {!history.length && (
            <div className="p-10 text-center text-sm text-slate-400">
              No deployments recorded yet. Deploy the project once to create the first snapshot.
            </div>
          )}
          {history.map((snapshot) => (
            <div key={snapshot.id} className="px-5 py-3 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800">{fmt(snapshot.timestamp)}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {snapshot.note ? `${snapshot.note} · ` : ''}
                  {snapshot.files.length} file{snapshot.files.length === 1 ? '' : 's'}
                </div>
                <div className="mt-1 text-[10.5px] font-mono text-slate-400 truncate">
                  {snapshot.files.map((f) => f.name).join(', ')}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onRestore(snapshot)}
                  className="flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md"
                  title="Load this snapshot into the editor without deploying"
                >
                  <RotateCcw className="w-3 h-3" /> Restore
                </button>
                <button
                  type="button"
                  onClick={() => void redeploy(snapshot)}
                  disabled={busyId !== null}
                  className="flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md disabled:opacity-50"
                  title="Deploy this snapshot as a new Flowable version"
                >
                  {busyId === snapshot.id ? (
                    <span className="w-3 h-3 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  ) : (
                    <UploadCloud className="w-3 h-3" />
                  )}
                  Redeploy
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-2 border-t border-slate-200 bg-slate-50 text-[10.5px] text-slate-500">
          Restore is local only. Redeploy is the safe rollback path: it creates a new version with the old XML.
        </div>
      </div>
    </div>
  );
};

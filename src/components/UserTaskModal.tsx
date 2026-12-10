/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ShieldAlert,
  User,
  Users,
  X,
} from 'lucide-react';
import { UserTaskInstance } from '../types/execution';

interface UserTaskModalProps {
  task: UserTaskInstance | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (formData: Record<string, any>) => void;
}

export const UserTaskModal: React.FC<UserTaskModalProps> = ({
  task,
  isOpen,
  onClose,
  onSubmit,
}) => {
  if (!isOpen || !task) return null;

  const [formData, setFormData] = useState<Record<string, any>>(() => {
    return { ...task.formValues };
  });

  const handleFieldChange = (key: string, val: any) => {
    setFormData((prev) => ({ ...prev, [key]: val }));
  };

  const handleQuickApprove = () => {
    const updated = {
      ...formData,
      decision: 'APPROVED',
      approvedFacilityLimit: formData.approvedFacilityLimit || 125000,
      approvedAmount: formData.approvedAmount || 125000,
      covenantNotes: formData.covenantNotes || 'Approved under standard risk covenants.',
    };
    onSubmit(updated);
  };

  const handleQuickDecline = () => {
    const updated = {
      ...formData,
      decision: 'REJECTED',
      rejectionReason: 'Exceeds maximum portfolio concentration limit.',
      covenantNotes: 'Rejected during underwriting committee inspection.',
    };
    onSubmit(updated);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(formData);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-blue-600/30 text-blue-400 border border-blue-500/30">
              <User className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-blue-400 font-semibold">
                  Active User Task
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  #{task.nodeId}
                </span>
              </div>
              <h3 className="text-sm font-semibold text-white leading-tight mt-0.5">
                {task.name}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Task Metadata Bar */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
          {task.assignee && (
            <div className="flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-slate-500">Assignee:</span>
              <span className="font-medium text-slate-900 font-mono text-[11px] truncate max-w-[170px]">
                {task.assignee}
              </span>
            </div>
          )}
          {task.candidateGroups && (
            <div className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-slate-500">Groups:</span>
              <span className="font-medium text-slate-900 font-mono text-[11px]">
                {task.candidateGroups}
              </span>
            </div>
          )}
          {task.dueDate && (
            <div className="flex items-center gap-1.5 text-amber-700">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>SLA Due:</span>
              <span className="font-semibold font-mono text-[11px]">{task.dueDate}</span>
            </div>
          )}
        </div>

        {/* Task Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
          {task.documentation && (
            <div className="p-3 bg-blue-50/60 border border-blue-200/80 rounded-lg text-xs text-blue-900 leading-relaxed">
              {task.documentation}
            </div>
          )}

          {/* Form Properties defined in BPMN XML */}
          {task.formProperties.length > 0 ? (
            <div className="space-y-3.5">
              <div className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
                Task Form Properties
              </div>

              {task.formProperties.map((fp) => {
                const varKey = fp.variable || fp.id;
                const currentVal = formData[varKey] ?? '';

                if (fp.type === 'enum' || fp.id === 'decision') {
                  return (
                    <div key={fp.id} className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-700">
                        {fp.name} {fp.required && <span className="text-red-500">*</span>}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleFieldChange(varKey, 'APPROVED')}
                          className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg border transition-all ${
                            currentVal === 'APPROVED'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>APPROVED</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFieldChange(varKey, 'REJECTED')}
                          className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg border transition-all ${
                            currentVal === 'REJECTED'
                              ? 'bg-red-600 text-white border-red-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>REJECTED</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                if (fp.type === 'long' || fp.type === 'number') {
                  return (
                    <div key={fp.id} className="space-y-1">
                      <label className="block text-xs font-medium text-slate-700">
                        {fp.name} {fp.required && <span className="text-red-500">*</span>}
                      </label>
                      <input
                        type="number"
                        value={currentVal}
                        onChange={(e) =>
                          handleFieldChange(varKey, Number(e.target.value) || 0)
                        }
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                  );
                }

                return (
                  <div key={fp.id} className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      {fp.name} {fp.required && <span className="text-red-500">*</span>}
                    </label>
                    <textarea
                      value={currentVal}
                      rows={2}
                      onChange={(e) => handleFieldChange(varKey, e.target.value)}
                      placeholder={`Enter ${fp.name}...`}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs font-medium text-slate-700">
                Decision / Outcome
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleFieldChange('decision', 'APPROVED')}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg border transition-all ${
                    formData.decision === 'APPROVED'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Approve Task
                </button>
                <button
                  type="button"
                  onClick={() => handleFieldChange('decision', 'REJECTED')}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg border transition-all ${
                    formData.decision === 'REJECTED'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Reject Task
                </button>
              </div>
            </div>
          )}

          {/* Quick Decision Shortcuts */}
          <div className="pt-2 border-t border-slate-200">
            <span className="text-[11px] text-slate-400 block mb-2 font-medium">
              Quick Shortcuts:
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleQuickApprove}
                className="flex-1 py-1.5 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-medium transition-colors"
              >
                ✓ Quick Approve ($125k)
              </button>
              <button
                type="button"
                onClick={handleQuickDecline}
                className="flex-1 py-1.5 px-3 bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 rounded-lg text-xs font-medium transition-colors"
              >
                ✕ Quick Reject
              </button>
            </div>
          </div>
        </form>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
          >
            Review Diagram First
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Complete User Task</span>
          </button>
        </div>
      </div>
    </div>
  );
};

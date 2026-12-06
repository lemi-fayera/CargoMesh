import { useEffect, useState } from 'react';
import {
  canManageOrganizationSettings,
  ORGANIZATION_ROLE_LABELS,
  ORGANIZATION_ROLE_TONES,
} from '../../constants/roles.js';
import { StatusBadge } from '../StatusBadge.jsx';

function formatTimestamp(value) {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export function OrganizationProfileCard({
  organization,
  activeMemberCount = 0,
  actorRole,
  status = 'loading',
  loadError = null,
  onRetry,
  onSaveProfile,
}) {
  const canEdit = canManageOrganizationSettings(actorRole);
  const [isEditing, setIsEditing] = useState(false);
  const [nameInput, setNameInput] = useState(organization?.name || '');
  const [validationError, setValidationError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setNameInput(organization?.name || '');
  }, [organization?.name]);

  async function handleSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setSaveError(null);
    setSaveSuccess(null);

    const normalizedName = nameInput.trim().replace(/\s+/g, ' ');
    if (normalizedName.length < 2 || normalizedName.length > 120) {
      setValidationError('Organization name must be between 2 and 120 characters.');
      return;
    }

    setIsSaving(true);
    try {
      await onSaveProfile({ name: normalizedName });
      setIsEditing(false);
      setSaveSuccess('Organization profile updated.');
    } catch (error) {
      setSaveError(error?.message || 'Unable to update organization profile.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="organization-profile-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1
            id="organization-profile-heading"
            className="text-xl font-semibold tracking-tight text-slate-900"
          >
            Organization Settings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage organization identity, active status, and access roles across your CargoMesh
            workspace.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge
            tone={ORGANIZATION_ROLE_TONES[actorRole] || 'neutral'}
            label={ORGANIZATION_ROLE_LABELS[actorRole] || actorRole || 'Member'}
          />
          {!canEdit && <StatusBadge tone="neutral" label="Read-only access" />}
          {canEdit && status === 'success' && !isEditing && (
            <button
              type="button"
              onClick={() => {
                setNameInput(organization?.name || '');
                setValidationError(null);
                setSaveError(null);
                setSaveSuccess(null);
                setIsEditing(true);
              }}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-slate-800"
            >
              Edit Profile
            </button>
          )}
        </div>
      </div>

      {status === 'loading' ? (
        <p role="status" className="mt-4 text-sm text-slate-600">
          Loading organization details...
        </p>
      ) : status === 'error' ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{loadError || 'Unable to load organization details.'}</span>
          <button
            type="button"
            onClick={onRetry}
            className="font-medium underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : !organization ? (
        <p className="mt-4 text-sm text-slate-500">No organization details available.</p>
      ) : (
        <div className="mt-5 space-y-5">
          {saveSuccess && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
            >
              {saveSuccess}
            </div>
          )}

          {(validationError || saveError) && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
            >
              {validationError || saveError}
            </div>
          )}

          {isEditing && canEdit ? (
            <form onSubmit={handleSubmit} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div>
                <label
                  htmlFor="organization-name-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Organization Name *
                </label>
                <input
                  id="organization-name-input"
                  type="text"
                  value={nameInput}
                  onChange={(event) => setNameInput(event.target.value)}
                  disabled={isSaving}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none sm:max-w-md"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Slug identifier ({organization.slug}) and organization ownership remain fixed.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSaving ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setIsEditing(false);
                    setNameInput(organization?.name || '');
                    setValidationError(null);
                    setSaveError(null);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          <dl className="grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs font-medium text-slate-500">Organization Name</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">{organization.name}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Identifier Slug</dt>
              <dd className="mt-1 font-mono text-xs text-slate-700">{organization.slug}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Status</dt>
              <dd className="mt-1">
                <StatusBadge
                  tone={organization.status === 'active' ? 'success' : 'warning'}
                  label={organization.status === 'active' ? 'Active' : organization.status}
                />
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Created By</dt>
              <dd className="mt-1 text-sm text-slate-800">
                {organization.createdBy?.fullName || 'Founding Owner'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Created On</dt>
              <dd className="mt-1 text-sm text-slate-800">
                {formatTimestamp(organization.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Active Team Members</dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">{activeMemberCount}</dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}

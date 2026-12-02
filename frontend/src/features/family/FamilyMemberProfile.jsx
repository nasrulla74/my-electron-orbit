import React from 'react';
import { UserRound } from 'lucide-react';

import { DetailSection, DetailField } from '@/components/common/detail-section';

import { StatusIndicator } from '@/components/common/status-indicator';

function valueOrDash(value) {
  return value || '—';
}

function formatCustomValue(field, value, members) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }

  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }

  if (field.type === 'member') {
    const match = members.find((row) => row.id === value);

    if (!match) return '—';

    return [match.profile.first_name, match.profile.middle_name, match.profile.last_name]
      .filter(Boolean)
      .join(' ');
  }

  if (Array.isArray(value)) {
    return value.join(', ') || '—';
  }

  return String(value);
}

export default function FamilyMemberProfile({ member, fields = [], members = [] }) {
  const profile = member.profile;

  const name = [profile.first_name, profile.middle_name, profile.last_name]
    .filter(Boolean)
    .join(' ');

  const status = member.archived ? 'Archived' : profile.living_status || 'Unknown';

  return (
    <div className="space-y-4">
      {/* Profile summary */}

      <div className="flex items-center gap-3 border-b border-border pb-3">
        {profile.photo ? (
          <img
            src={profile.photo}
            alt={name}
            className="size-16 rounded-md border border-border object-cover"
          />
        ) : (
          <div className="flex size-16 items-center justify-center rounded-md border border-border bg-muted">
            <UserRound size={28} className="text-muted-foreground" />
          </div>
        )}

        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground">{name || 'New member'}</div>

          <div className="mt-1 text-xs text-muted-foreground">
            {profile.occupation || 'Family member'}
          </div>

          <div className="mt-2">
            <StatusIndicator label={status} tone={status === 'Living' ? 'success' : 'neutral'} />
          </div>
        </div>
      </div>

      <DetailSection title="Personal information">
        <DetailField label="First name">{valueOrDash(profile.first_name)}</DetailField>

        <DetailField label="Middle name">{valueOrDash(profile.middle_name)}</DetailField>

        <DetailField label="Last name">{valueOrDash(profile.last_name)}</DetailField>

        <DetailField label="Gender">{valueOrDash(profile.gender)}</DetailField>

        <DetailField label="Date of birth">{valueOrDash(profile.birth_date)}</DetailField>

        <DetailField label="Birthplace">{valueOrDash(profile.birth_place)}</DetailField>

        <DetailField label="Nationality">{valueOrDash(profile.nationality)}</DetailField>

        <DetailField label="Marital status">{valueOrDash(profile.marital_status)}</DetailField>

        <DetailField label="Visibility">
          {profile.visibility === 'private' ? 'Private' : 'Family access'}
        </DetailField>
      </DetailSection>

      <DetailSection title="Contact information">
        <DetailField label="Phone">{valueOrDash(profile.phones)}</DetailField>

        <DetailField label="Email">{valueOrDash(profile.emails)}</DetailField>
      </DetailSection>

      <DetailSection title="Background">
        <DetailField label="Occupation">{valueOrDash(profile.occupation)}</DetailField>

        <DetailField label="Education">{valueOrDash(profile.education)}</DetailField>

        <DetailField label="Languages">{valueOrDash(profile.languages)}</DetailField>

        <DetailField label="Interests">{valueOrDash(profile.interests)}</DetailField>
      </DetailSection>

      {profile.living_status === 'Deceased' && (
        <DetailSection title="Deceased information">
          <DetailField label="Date of death">{valueOrDash(profile.death_date)}</DetailField>

          <DetailField label="Place of death">{valueOrDash(profile.death_place)}</DetailField>
        </DetailSection>
      )}

      {fields.length > 0 && (
        <DetailSection title="Custom fields">
          {fields.map((field) => {
            const hidden = field.sensitive || member.hidden?.includes(field.id);

            return (
              <DetailField key={field.id} label={field.label}>
                {hidden ? '••••••••' : formatCustomValue(field, member.custom?.[field.id], members)}
              </DetailField>
            );
          })}
        </DetailSection>
      )}

      {profile.biography && (
        <DetailSection title="Biography">
          <div className="whitespace-pre-wrap break-words text-xs text-foreground">
            {profile.biography}
          </div>
        </DetailSection>
      )}

      {profile.notes && (
        <DetailSection title="Notes">
          <div className="whitespace-pre-wrap break-words text-xs text-foreground">
            {profile.notes}
          </div>
        </DetailSection>
      )}
    </div>
  );
}

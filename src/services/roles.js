// User roles in the system.
export const ROLES = Object.freeze({
  TANOD: 'tanod',
  SECRETARY: 'secretary',
  CAPTAIN: 'captain',
});

export const ROLE_VALUES = Object.values(ROLES);

export const ROLE_LABELS = Object.freeze({
  tanod: 'Barangay Tanod',
  secretary: 'Barangay Secretary',
  captain: 'Barangay Captain',
});

export const USER_STATUSES = Object.freeze(['pending', 'active', 'disabled']);

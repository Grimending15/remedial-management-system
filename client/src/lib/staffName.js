export function staffTitle(user) {
  if (!user) return '';
  return String(user.gender || '').toUpperCase() === 'FEMALE' ? 'Mrs.' : 'Mr.';
}

export function staffSurname(user) {
  const parts = String(user?.full_name || user?.fullName || '').trim().split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

export function formatStaffName(user) {
  if (!user) return '';
  const surname = staffSurname(user);
  if (!surname) return user.full_name || user.fullName || '';
  return `${staffTitle(user)} ${surname}`;
}

const resetMarker = 'spbm_login_identifiers_cleared_v1';
const rememberedIdentifierKeys = ['spbm_staff_identifier', 'spbm_parent_identifier'];

export function getRememberedIdentifier(key) {
  if (localStorage.getItem(resetMarker) !== 'done') {
    rememberedIdentifierKeys.forEach((identifierKey) => localStorage.removeItem(identifierKey));
    localStorage.setItem(resetMarker, 'done');
  }
  return localStorage.getItem(key) || '';
}

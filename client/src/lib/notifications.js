import { toast } from 'react-toastify';

const toastOptions = {
  position: 'top-right',
  autoClose: 3500,
  hideProgressBar: true,
  closeOnClick: true,
  pauseOnHover: true,
  draggable: true,
};

function getSuccessMessage(result, override) {
  if (override) return override;
  const data = result?.data;
  const message = data?.message || result?.message;
  if (message) return message;
  if (result?.wasForced !== undefined) return 'Password updated successfully.';
  if (result?.accessToken && result?.user) return 'Signed in successfully.';

  const url = result?.config?.url || '';
  if (url.includes('/promote')) return 'Learner promoted successfully.';
  if (url.includes('/re-enroll')) return 'Learner re-enrolled successfully.';
  if (url.includes('/exit')) return 'Learner exit recorded successfully.';

  const method = result?.config?.method?.toLowerCase();
  if (method === 'delete') return 'Deleted successfully.';
  if (method === 'post') return 'Created successfully.';
  if (method === 'put' || method === 'patch') return 'Saved successfully.';
  return 'Operation completed successfully.';
}

export function notifySuccess(result, override) {
  toast.success(getSuccessMessage(result, override), {
    ...toastOptions,
    style: { backgroundColor: '#166534', color: '#fff', borderRadius: '12px' },
  });
}

function getClientErrorMessage(error) {
  const response = error?.response;
  const serverMessage = response?.data?.message;
  if (typeof serverMessage === 'string' && serverMessage.trim()) {
    return serverMessage;
  }
  if (error?.isAxiosError && !response) {
    return 'Unable to connect. Check your connection and try again.';
  }

  const messagesByStatus = {
    400: 'Some information is missing or invalid. Check your entries and try again.',
    401: 'Your session has expired. Sign in again.',
    403: 'You do not have permission to do that.',
    404: 'We could not find the requested information.',
    409: 'This action conflicts with the current records. Review them and try again.',
    422: 'Some information needs attention. Check your entries and try again.',
    429: 'Too many requests. Wait a moment and try again.',
    500: 'We could not complete your request because of a system problem. Please try again.',
    502: 'The service is temporarily unavailable. Please try again shortly.',
    503: 'The service is temporarily unavailable. Please try again shortly.',
    504: 'The service took too long to respond. Please try again.',
  };
  return messagesByStatus[response?.status] || 'We could not complete that action. Please try again.';
}

export function notifyError(error) {
  const message = getClientErrorMessage(error);
  toast.error(message, {
    ...toastOptions,
    style: { backgroundColor: '#b91c1c', color: '#fff', borderRadius: '12px' },
  });
}

export async function confirmAction({
  title,
  text,
  confirmText = 'Continue',
  cancelText = 'Cancel',
  danger = true,
}) {
  const [{ default: Swal }] = await Promise.all([
    import('sweetalert2'),
    import('sweetalert2/dist/sweetalert2.min.css'),
  ]);
  const result = await Swal.fire({
    title,
    text,
    icon: 'warning',
    position: 'center',
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    confirmButtonColor: danger ? '#b91c1c' : '#166534',
    cancelButtonColor: '#78716c',
    reverseButtons: true,
    focusCancel: true,
  });
  return result.isConfirmed;
}

export async function confirmWithPasscode({
  title,
  text,
  confirmText = 'Delete',
  cancelText = 'Cancel',
  inputPlaceholder = 'Enter your account password',
}) {
  const [{ default: Swal }] = await Promise.all([
    import('sweetalert2'),
    import('sweetalert2/dist/sweetalert2.min.css'),
  ]);
  const result = await Swal.fire({
    title,
    text,
    icon: 'warning',
    input: 'password',
    inputLabel: 'Your password',
    inputPlaceholder,
    inputAttributes: { autocapitalize: 'off', autocorrect: 'off' },
    showCancelButton: true,
    confirmButtonText,
    cancelButtonText,
    confirmButtonColor: '#b91c1c',
    cancelButtonColor: '#78716c',
    reverseButtons: true,
    focusCancel: true,
    preConfirm: (passcode) => {
      if (!passcode || String(passcode).trim() === '') {
        Swal.showValidationMessage('Password is required');
        return false;
      }
      return passcode;
    },
  });
  return result.isConfirmed ? result.value : null;
}

import i18n from './i18n';

// Match known API errors only at display time. Keep the original errors for callers and logs.
const errorKeys = new Map<string, string>([
  ['User not found', 'account-not-found'],
  ['Current user not found', 'account-not-found'],
  ['Incorrect password', 'password-error'],
  ['Password error', 'password-error'],
  ['password is incorrect', 'password-error'],
  ['Invalid account credentials', 'user-or-password-error'],
  ['Username already exists', 'username-taken'],
  ['not allow register', 'registration-disabled'],
  ['Original password is incorrect', 'current-password-wrong'],
  ['Original password is required when changing password', 'current-password-required'],
  ['Password is required', 'password-required'],
  ['Login error', 'login-failed'],
  ['Authentication failed', 'verification-failed'],
  ['Verification failed', 'verification-failed'],
  ['Invalid verification code', 'invalid-verification-code'],
  ['Too many verification attempts', 'verification-limit'],
  ['Too many login attempts, try again later', 'verification-limit'],
  ['Invalid or expired login challenge', 'invalid-login-challenge'],
  ['Login challenge already used or expired', 'invalid-login-challenge'],
  ['Unable to start verification', 'verification-start-failed'],
  ['Token expired', 'session-expired'],
  ['Invalid token', 'session-expired'],
  ['Not authenticated', 'sign-in-required'],
  ['Unauthorized', 'sign-in-required'],
  ['Access denied', 'access-denied'],
  ['Note not found', 'note-not-found'],
  ['Note not found or you do not have access', 'note-access-error'],
  ['Note not found or access denied', 'note-access-error'],
  ['Note not found or you do not have edit permission', 'note-edit-error'],
  ['Some notes cannot be deleted as you are not the owner', 'note-delete-error'],
  ['Version not found', 'version-not-found'],
  ['Tag not found', 'tag-not-found'],
  ['You do not have permission to comment on this note', 'comment-denied'],
  ['You do not have permission to view comments for this note', 'comments-hidden'],
  ['Comment not found or no permission', 'comment-access-error'],
  ['Parent comment not found', 'parent-comment-missing'],
  ['File names cannot contain path separators', 'invalid-file-name'],
  ['File not found', 'file-not-found'],
  ['Attachment not found', 'file-not-found'],
  ['Attachments not found', 'files-not-found'],
  ['Attachment not found or you do not have permission to delete it', 'attachment-delete-error'],
  ['Upload failed', 'upload-failed'],
  ['No files received.', 'no-files-received'],
  ['Failed to fetch', 'network-request-failed'],
  ['Network Error', 'network-request-failed'],
  ['Internal server error', 'internal-server-error'],
  ['Provider not found', 'ai-provider-missing'],
  ['ai error', 'ai-request-error'],
  ['Failed to rename folder', 'folder-rename-error'],
  ['Failed to rename file', 'file-rename-error'],
  ['Failed to move files', 'file-move-error'],
  ['Failed to delete folder', 'folder-delete-error'],
  ['Failed to delete file', 'file-delete-error'],
  ['Connection test failed', 'connection-test-error'],
  ['user not found', 'account-not-found'],
  ['error', 'error'],
]);

export function serverMessage(message: string): string {
  // The closed registration error is shown as readable text in every language, English by default.
  if (i18n.resolvedLanguage !== 'he' && message !== 'not allow register') return message;
  // File operations and connection tests append a diagnostic after the first colon.
  const separator = message.indexOf(': ');
  const label = separator < 0 ? message : message.slice(0, separator);
  const key = errorKeys.get(label);
  return key ? i18n.t(key) + message.slice(label.length) : message;
}

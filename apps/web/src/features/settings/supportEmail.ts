/** A new message to a person, with the subject and text filled in for them to check first. */
export const supportEmail = (subject: string, body = '') =>
  'mailto:support@nasrinai.com?subject=' + encodeURIComponent(subject) + (body && '&body=' + encodeURIComponent(body));

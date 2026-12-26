/** Names and public pages of the legal documents. The texts themselves load only when one is opened. */
export const POLICIES = [
  {id: 'terms-of-service', title: 'Terms of Service', tab: 'Terms', page: '/terms'},
  {id: 'privacy-policy', title: 'Privacy Policy', tab: 'Privacy', page: '/privacy'},
  {id: 'retention', title: 'Data retention policy', tab: 'Retention', page: '/retention'},
] as const;

export type PolicyId = typeof POLICIES[number]['id'];

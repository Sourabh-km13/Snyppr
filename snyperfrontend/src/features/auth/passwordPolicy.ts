export const passwordMinLength = 8;
export const passwordMaxLength = 256;
export const passwordRequirements = 'Use 8 to 256 characters with at least two of these groups: uppercase, lowercase, digits, or other characters.';

export function passwordGroupCount(password: string) {
  return [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(group => group.test(password)).length;
}

export function meetsPasswordPolicy(password: string) {
  return password.length >= passwordMinLength && password.length <= passwordMaxLength && passwordGroupCount(password) >= 2;
}

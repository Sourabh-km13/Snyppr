import { post } from '../../api/http';

export function requestOtp(path: 'signup' | 'forgot-password', email: string) {
    return post<{ delivery?: 'sent'; message: string }>('/auth/' + path, { email });
}

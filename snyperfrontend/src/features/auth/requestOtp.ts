import { post } from '../../api/http';
import { authenticatedRequest } from '../../state/useAuthStore';

export function requestOtp(path: 'signup' | 'forgot-password', email: string) {
    return post<{ delivery?: 'sent'; message: string }>('/auth/' + path, { email });
}

export function requestPasswordResetCode() {
    return authenticatedRequest<void>('/auth/reset-password', { method: 'POST' });
}

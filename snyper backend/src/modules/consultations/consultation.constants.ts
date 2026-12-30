export const consultationFeature = 'ONE_ON_ONE_CONSULTATION';
export const consultationDurations = [15, 30, 45, 60, 90] as const;
export const consultationTimeZone = 'Asia/Kolkata';
export const consultationStatuses = ['REQUESTED', 'SCHEDULED', 'REJECTED', 'COMPLETED', 'CANCELLED', 'AWAITING_OUTCOME', 'EXPIRED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED'] as const;
export const consultationNotificationEvents = ['SCHEDULED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED', 'DID_NOT_TAKE_PLACE', 'UNVERIFIED'] as const;
export const consultationSections = ['requested', 'upcoming', 'awaiting', 'history'] as const;
export const consultationMonthlyLimit = 2;

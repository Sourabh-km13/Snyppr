export const consultationFeature = 'ONE_ON_ONE_CONSULTATION';
export const consultationDurations = [15, 30, 45, 60, 90] as const;
export const consultationTimeZone = 'Asia/Kolkata';
export const consultationStatuses = ['REQUESTED', 'SCHEDULED', 'REJECTED', 'COMPLETED', 'CANCELLED'] as const;
export const consultationSections = ['requested', 'upcoming', 'awaiting', 'history'] as const;
export const consultationMonthlyLimit = 2;

import { NotificationItem, Prediction, SubscriptionPlan, TraderProfile, User } from '../types';
import { ApiResponse, NotFoundError, PaginatedResponse } from './types';
import { MOCK_NOTIFICATIONS, MOCK_PREDICTIONS, MOCK_SUBSCRIPTION_PLANS, MOCK_TRADERS, MOCK_USERS } from './fixtures';

const delay = (ms: number = 200) => new Promise((resolve) => setTimeout(resolve, ms));

class MockPredictionService {
  private predictions: Prediction[] = [...MOCK_PREDICTIONS];

  async getPredictions(filters?: {
    instrument?: string;
    direction?: string;
    status?: string;
    timeframe?: string;
    traderId?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResponse<Prediction>> {
    await delay();
    let result = [...this.predictions];

    if (filters?.instrument) {
      result = result.filter((p) => p.instrument.toLowerCase().includes(filters.instrument!.toLowerCase()));
    }
    if (filters?.direction) {
      result = result.filter((p) => p.direction === filters.direction);
    }
    if (filters?.status) {
      result = result.filter((p) => p.status === filters.status);
    }
    if (filters?.timeframe) {
      result = result.filter((p) => p.timeframe === filters.timeframe);
    }
    if (filters?.traderId) {
      result = result.filter((p) => p.traderId === filters.traderId);
    }
    if (filters?.search) {
      const query = filters.search.toLowerCase();
      result = result.filter(
        (p) =>
          p.title.toLowerCase().includes(query) ||
          p.instrument.toLowerCase().includes(query) ||
          p.strategy.toLowerCase().includes(query) ||
          p.trader.displayName.toLowerCase().includes(query)
      );
    }

    const page = filters?.page || 1;
    const pageSize = filters?.pageSize || 12;
    const totalItems = result.length;
    const totalPages = Math.ceil(totalItems / pageSize) || 1;
    const paginatedItems = result.slice((page - 1) * pageSize, page * pageSize);

    return {
      success: true,
      data: paginatedItems,
      pagination: { page, pageSize, totalItems, totalPages },
      timestamp: new Date().toISOString(),
    };
  }

}

class MockTraderService {
  private traders = [...MOCK_TRADERS];

  async getTraders(search?: string): Promise<ApiResponse<TraderProfile[]>> {
    await delay();
    let result = [...this.traders];
    if (search) {
      const q = search.toLowerCase();
      result = result.filter((t) => t.displayName.toLowerCase().includes(q) || t.handle.toLowerCase().includes(q));
    }
    return { success: true, data: result, timestamp: new Date().toISOString() };
  }

  async getTraderById(id: string): Promise<ApiResponse<TraderProfile>> {
    await delay();
    const trader = this.traders.find((t) => t.id === id || t.userId === id);
    if (!trader) throw new NotFoundError('Trader profile not found');
    return { success: true, data: trader, timestamp: new Date().toISOString() };
  }

  async followTrader(traderId: string): Promise<ApiResponse<{ success: boolean; isFollowing: boolean }>> {
    await delay();
    return { success: true, data: { success: true, isFollowing: true }, timestamp: new Date().toISOString() };
  }
}

class MockUserService {
  async getCurrentUser(): Promise<ApiResponse<User>> {
    await delay();
    return { success: true, data: MOCK_USERS[3], timestamp: new Date().toISOString() };
  }

  async getWatchlist(): Promise<ApiResponse<Prediction[]>> {
    await delay();
    return { success: true, data: MOCK_PREDICTIONS.filter((p) => p.isSaved), timestamp: new Date().toISOString() };
  }

  async toggleWatchlist(predictionId: string): Promise<ApiResponse<{ isSaved: boolean }>> {
    await delay();
    return { success: true, data: { isSaved: true }, timestamp: new Date().toISOString() };
  }

  async updateProfile(_data: { full_name?: string; username?: string; avatar_url?: string | null }): Promise<ApiResponse<User>> {
    await delay();
    return { success: true, data: MOCK_USERS[3], timestamp: new Date().toISOString() };
  }
}

class MockSubscriptionService {
  async getPlans(): Promise<ApiResponse<SubscriptionPlan[]>> {
    await delay();
    return { success: true, data: MOCK_SUBSCRIPTION_PLANS, timestamp: new Date().toISOString() };
  }

  async getMySubscriptions(): Promise<ApiResponse<import('../types').UserSubscription[]>> {
    await delay();
    return { success: true, data: [], timestamp: new Date().toISOString() };
  }

  async subscribeToPlan(_planId: string): Promise<ApiResponse<{ subscriptionId: string; status: string }>> {
    await delay();
    return { success: true, data: { subscriptionId: `sub_${Date.now()}`, status: 'ACTIVE' }, timestamp: new Date().toISOString() };
  }
}

class MockNotificationService {
  private notifications = [...MOCK_NOTIFICATIONS];

  async getNotifications(): Promise<ApiResponse<NotificationItem[]>> {
    await delay();
    return { success: true, data: this.notifications, timestamp: new Date().toISOString() };
  }

  async markAsRead(id: string): Promise<ApiResponse<void>> {
    await delay();
    this.notifications = this.notifications.map((n) =>
      n.id === id ? { ...n, read: true } : n
    );
    return { success: true, data: undefined, timestamp: new Date().toISOString() };
  }

  async markAllAsRead(): Promise<ApiResponse<void>> {
    await delay();
    this.notifications = this.notifications.map((n) => ({ ...n, read: true }));
    return { success: true, data: undefined, timestamp: new Date().toISOString() };
  }
}

export const mockPredictionApi = new MockPredictionService();
export const mockTraderApi = new MockTraderService();
export const mockUserApi = new MockUserService();
export const mockSubscriptionApi = new MockSubscriptionService();
export const mockNotificationApi = new MockNotificationService();

import { create } from 'zustand';
import { MOCK_TICKERS } from '../preview/fixtures';
import { MarketTicker } from '../types';

interface MarketState {
  activeSymbol: string;
  tickers: MarketTicker[];
  setActiveSymbol: (symbol: string) => void;
  updateTickerPrice: (symbol: string, newPrice: number) => void;
  refreshTickers: () => Promise<void>;
}

export const useMarketStore = create<MarketState>((set) => ({
  activeSymbol: 'BTC/USDT',
  tickers: MOCK_TICKERS,

  setActiveSymbol: (symbol) => set({ activeSymbol: symbol }),

  updateTickerPrice: (symbol, newPrice) =>
    set((state) => ({
      tickers: state.tickers.map((t) => t.symbol === symbol ? { ...t, price: newPrice } : t),
    })),

  refreshTickers: async () => set({ tickers: MOCK_TICKERS }),
}));

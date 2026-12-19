import { create } from 'zustand';
import cardsData from '../data/cards.json';
import type { Card } from '../types/card';

interface CardStoreState {
  cards: Card[];
  searchQuery: string;
  selectedSet: string;
  selectedType: string;
  selectedSchool: string;
  showParallels: boolean;
  selectedCard: Card | null;
  setSearchQuery: (query: string) => void;
  setSelectedSet: (setCode: string) => void;
  setSelectedType: (cardType: string) => void;
  setSelectedSchool: (school: string) => void;
  setShowParallels: (show: boolean) => void;
  setSelectedCard: (card: Card | null) => void;
  resetFilters: () => void;
}

export const useCardStore = create<CardStoreState>((set) => ({
  cards: cardsData as Card[],
  searchQuery: '',
  selectedSet: 'ALL',
  selectedType: 'ALL',
  selectedSchool: 'ALL',
  showParallels: true,
  selectedCard: null,
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setSelectedSet: (selectedSet) => set({ selectedSet }),
  setSelectedType: (selectedType) => set({ selectedType }),
  setSelectedSchool: (selectedSchool) => set({ selectedSchool }),
  setShowParallels: (showParallels) => set({ showParallels }),
  setSelectedCard: (selectedCard) => set({ selectedCard }),
  resetFilters: () =>
    set({
      searchQuery: '',
      selectedSet: 'ALL',
      selectedType: 'ALL',
      selectedSchool: 'ALL',
      showParallels: true,
    }),
}));

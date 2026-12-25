import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Term } from '../types';
import { extractApiError, mobileApi } from '../lib/api';
import { useAuth } from './AuthContext';

interface TermContextValue {
  terms: Term[];
  selectedTerm: Term | null;
  selectedTermId: string;
  loadingTerms: boolean;
  termError: string;
  selectTerm: (termId: string) => void;
  refreshTerms: () => Promise<void>;
}

const TermContext = createContext<TermContextValue | null>(null);

function pickDefaultTerm(list: Term[]): Term | null {
  if (!list.length) return null;
  return (
    list.find((t) => t.status === 'ACTIVE') ||
    list.find((t) => t.status === 'REVIEWING') ||
    list[0]
  );
}

export const TermProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [terms, setTerms] = useState<Term[]>([]);
  const [selectedTermId, setSelectedTermId] = useState<string>('');
  const [loadingTerms, setLoadingTerms] = useState<boolean>(false);
  const [termError, setTermError] = useState<string>('');

  const refreshTerms = useCallback(async () => {
    if (!user || user.isFirstLogin) return;
    setLoadingTerms(true);
    setTermError('');
    try {
      const list = await mobileApi.getTerms();
      setTerms(list);
      setSelectedTermId((prev) => {
        if (prev && list.some((t) => t.id === prev)) return prev;
        return pickDefaultTerm(list)?.id ?? '';
      });
    } catch (err) {
      setTermError(extractApiError(err).message);
    } finally {
      setLoadingTerms(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user || user.isFirstLogin) {
      setTerms([]);
      setSelectedTermId('');
      return;
    }
    void refreshTerms();
  }, [user, refreshTerms]);

  const selectedTerm =
    terms.find((t) => t.id === selectedTermId) || pickDefaultTerm(terms);

  const selectTerm = useCallback((termId: string) => {
    setSelectedTermId(termId);
  }, []);

  return (
    <TermContext.Provider
      value={{
        terms,
        selectedTerm,
        selectedTermId: selectedTerm?.id ?? '',
        loadingTerms,
        termError,
        selectTerm,
        refreshTerms,
      }}
    >
      {children}
    </TermContext.Provider>
  );
};

export function useTerm(): TermContextValue {
  const ctx = useContext(TermContext);
  if (!ctx) {
    throw new Error('useTerm must be used within TermProvider');
  }
  return ctx;
}

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StorageKeys } from "../../core/storage";
import { onTenantChanged } from "../../core/sessionEvents";
import { clearTaxRegimeCache, fetchTaxRegime } from "./fetchTaxRegime";
import { setBooksCurrency } from "../../utils/money";
import companyService from "../../services/company.service";
import type { TaxRegimePayload } from "./taxRegimeTypes";

type TaxRegimeContextValue = {
  regime: TaxRegimePayload | null;
  tenantId: string | null;
  loading: boolean;
  error: unknown;
  refetch: () => Promise<void>;
  fallbackTick?: number;
};

const TaxRegimeContext = createContext<TaxRegimeContextValue>({
  regime: null,
  tenantId: null,
  loading: false,
  error: null,
  refetch: async () => {},
});

export function TaxRegimeProvider({ children }: { children: ReactNode }) {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [regime, setRegime] = useState<TaxRegimePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const loadGeneration = useRef(0);
  // The company whose books currency formatBooks() is using.
  const currencyTenant = useRef<string | null>(null);
  // Bumped when the currency comes from the company profile, so screens re-render in it.
  const [fallbackTick, setFallbackTick] = useState(0);

  useEffect(() => {
    let active = true;
    const syncTenantFromStorage = () =>
      AsyncStorage.getItem(StorageKeys.tenantId).then((id) => {
        if (active) {
          setTenantId(id);
        }
      });
    void syncTenantFromStorage();
    const unsub = onTenantChanged((id) => {
      if (active) {
        setTenantId(id);
        return;
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const load = useCallback(async () => {
    if (!tenantId) {
      loadGeneration.current += 1;
      setBooksCurrency(null);
      setRegime(null);
      setLoading(false);
      setError(null);
      return;
    }
    const generation = loadGeneration.current + 1;
    loadGeneration.current = generation;
    if (currencyTenant.current !== tenantId) {
      // Never show a new company's amounts in the previous company's currency or tax setup.
      setBooksCurrency(null);
      setRegime(null);
      currencyTenant.current = tenantId;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTaxRegime(tenantId);
      if (generation !== loadGeneration.current) {
        return;
      }
      // Before setRegime, so screens re-rendering on the new regime format in its currency.
      setBooksCurrency(data?.base_currency);
      setRegime(data);
    } catch (e) {
      if (generation !== loadGeneration.current) {
        return;
      }
      // Keep this company's currency if it was known (a failed refetch); otherwise take it from
      // the company profile rather than showing another currency's symbol.
      setRegime(null);
      setError(e);
      void companyService.getCurrent().then((company) => {
        if (generation === loadGeneration.current && company?.base_currency) {
          setBooksCurrency(company.base_currency);
          setFallbackTick((tick) => tick + 1);
        }
      });
    } finally {
      if (generation === loadGeneration.current) {
        setLoading(false);
      }
    }
  }, [tenantId]);

  useEffect(() => {
    clearTaxRegimeCache(tenantId);
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- fetch regime after tenant switch
  }, [tenantId, load]);

  const refetch = useCallback(async () => {
    clearTaxRegimeCache(tenantId);
    await load();
  }, [tenantId, load]);

  const value = useMemo(
    () => ({ regime, tenantId, loading, error, refetch, fallbackTick }),
    [regime, tenantId, loading, error, refetch, fallbackTick]
  );

  return <TaxRegimeContext.Provider value={value}>{children}</TaxRegimeContext.Provider>;
}

export function useTaxRegimeContext(): TaxRegimeContextValue {
  return useContext(TaxRegimeContext);
}

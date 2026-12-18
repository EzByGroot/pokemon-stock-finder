import { useEffect, useRef, useState } from 'react';
import type { Retailer } from './types';

/**
 * « Vérifier sur le site » : la plupart des enseignes affichent la disponibilité dans un
 * magasin précis sur leur site (retrait en magasin, drive…), sans la publier pour les
 * applications. L'app ouvre donc la bonne page ; vous regardez, puis vous revenez et
 * indiquez ce que vous avez vu (signalement daté, marqué « vu sur le site »).
 */
export function verifyUrl(retailer: Retailer | undefined, productName?: string): string | null {
  if (!productName && retailer?.pokemonUrl) return retailer.pokemonUrl;
  if (!retailer?.searchUrl) return null;
  const q = productName ? `${productName.replace(/\s+–\s+/g, ' ')}` : 'Pokémon';
  return retailer.searchUrl.replace(encodeURIComponent('Pokémon'), encodeURIComponent(q));
}

export interface PendingVerify {
  storeId: string;
  storeName: string;
  retailerName: string;
  productId?: string;
  at: number;
}

/** Retour dans l'app après la vérification : on demande ce qui a été vu. */
export function useVerify(onReturn: (p: PendingVerify) => void) {
  const [pending, setPending] = useState<PendingVerify | null>(null);
  const cb = useRef(onReturn);
  cb.current = onReturn;
  useEffect(() => {
    if (!pending) return;
    const back = () => {
      if (document.visibilityState !== 'visible' || Date.now() - pending.at < 2500) return;
      setPending(null);
      cb.current(pending);
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, [pending]);
  return {
    pending,
    start: (p: Omit<PendingVerify, 'at'>) => setPending({ ...p, at: Date.now() }),
    /** Bandeau « Qu'avez-vous vu ? » : utile si le téléphone ne signale pas le retour dans l'app. */
    answer: () => {
      if (!pending) return;
      setPending(null);
      cb.current(pending);
    },
    cancel: () => setPending(null),
  };
}

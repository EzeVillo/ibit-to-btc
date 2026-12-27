import { translator } from './i18n.ts';
import type { Market } from './market.ts';
import type { Asset } from './conversion.ts';
import { GLOBAL_SOURCES, SOURCES } from './rates.ts';

export function html(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function assetInfo(market: Market): Record<Asset, { label: string; subtitle: string; inputLabel: string; unit: string }> {
  const t = translator(market);
  return {
    cedear: { label: 'CEDEAR', subtitle: t('cedearSubtitle'), inputLabel: t('cedearInput'), unit: 'CEDEAR' },
    ibit: { label: 'IBIT', subtitle: t('ibitSubtitle'), inputLabel: t('ibitInput'), unit: 'IBIT' },
    btc: { label: 'BTC', subtitle: 'Bitcoin', inputLabel: t('btcInput'), unit: 'BTC' },
    sats: { label: 'Satoshis', subtitle: t('satsSubtitle'), inputLabel: t('satsInput'), unit: 'sats' },
    usd: { label: market === 'ar' ? 'USD MEP' : 'USD', subtitle: market === 'ar' ? 'IBITD' : t('usdSubtitle'), inputLabel: t(market === 'ar' ? 'mepInput' : 'usdInput'), unit: market === 'ar' ? 'USD MEP' : 'USD' },
    usd_ccl: { label: 'USD CCL', subtitle: 'IBITC', inputLabel: t('cclInput'), unit: 'USD CCL' },
    ars: { label: 'ARS', subtitle: 'IBIT', inputLabel: t('arsInput'), unit: 'ARS' },
  };
}

function cedearMethodMarkup(market: Market): string {
  const t = translator(market);
  return market === 'ar' ? `<div class="method-item"><h2>${t('cedearMethodTitle')}</h2><p id="cedear-method">${t('cedearMethod')}</p><a href="${SOURCES.cedear}" target="_blank" rel="noopener noreferrer">${t('comafiLink')}</a></div>` : '';
}

export function methodologyMarkup(market: Market): string {
  const t = translator(market);
  return `<div class="methodology-content">
    ${cedearMethodMarkup(market)}
    <div class="method-item"><h2>${t('btcMethodTitle')}</h2><p id="btc-method">${t('btcMethod')}</p><p>${t('btcMethodReason')}</p><p>${t('fundTrading')}</p><p>${t('fundFees')}${market === 'ar' ? ` ${t('cedearFees')}` : ''}</p><a href="${SOURCES.fund}" target="_blank" rel="noopener noreferrer">${t('isharesLink')}</a></div>
    <div class="method-item"><h2>${t('satsMethodTitle')}</h2><p>${t('satsMethod')}</p></div>
    <div class="method-item"><h2>${t(market === 'ar' ? 'moneyMethodTitleAr' : 'moneyMethodTitleGlobal')}</h2><p id="money-method">${t(market === 'ar' ? 'moneyMethodAr' : 'moneyMethodGlobal')}</p><p class="market-detail" id="market-detail">${t('marketLoading')}</p><a href="${market === 'ar' ? 'https://data912.com/' : GLOBAL_SOURCES.quotes}" target="_blank" rel="noopener noreferrer">${t(market === 'ar' ? 'providerLink' : 'bitcoinPriceLink')}</a></div>
    <p class="method-disclaimer">${t('disclaimer')}</p>
  </div>`;
}

function priceSourcesMarkup(market: Market): string {
  const t = translator(market);
  return `<p><a href="${GLOBAL_SOURCES.quotes}" target="_blank" rel="noopener noreferrer">${t('bitcoinPriceLink')}</a></p>${market === 'ar' ? `<p><a href="https://data912.com/" target="_blank" rel="noopener noreferrer">${t('cedearPriceLink')}</a></p>` : ''}`;
}

export function targetMethodologyMarkup(market: Market): string {
  const t = translator(market);
  return `<div class="methodology-content">
    <div class="method-item"><h2>${t('targetMethodTitle')}</h2><p>${t(market === 'ar' ? 'targetMethodAr' : 'targetMethodGlobal')}</p>${priceSourcesMarkup(market)}</div>
    <div class="method-item"><h2>${t('btcMethodTitle')}</h2><p id="btc-method">${t('btcMethod')}</p><p>${t('btcMethodReason')}</p><p>${t('fundFees')}</p><a href="${SOURCES.fund}" target="_blank" rel="noopener noreferrer">${t('isharesLink')}</a></div>
    ${cedearMethodMarkup(market)}
  </div>`;
}

export function averageMethodologyMarkup(market: Market): string {
  const t = translator(market);
  return `<div class="methodology-content">
    <div class="method-item"><h2>${t('averageMethodTitle')}</h2><p>${t('averageMethod')}</p><p>${t('averageMethodUsd')}</p></div>
    <div class="method-item"><h2>${t('gainMethodTitle')}</h2><p>${t(market === 'ar' ? 'gainMethodAr' : 'gainMethodGlobal')}</p>${priceSourcesMarkup(market)}</div>
    <div class="method-item"><h2>${t('btcMethodTitle')}</h2><p id="btc-method">${t('btcMethod')}</p><p>${t('btcMethodReason')}</p><p>${t(market === 'ar' ? 'costFeesAr' : 'costFeesGlobal')}</p><a href="${SOURCES.fund}" target="_blank" rel="noopener noreferrer">${t('isharesLink')}</a></div>
    ${cedearMethodMarkup(market)}
    ${market === 'ar' ? `<div class="method-item"><h2>${t('pesosMethodTitle')}</h2><p>${t('pesosMethod')}</p></div>` : ''}
    <div class="method-item"><h2>${t('averageReferenceTitle')}</h2><p>${t(market === 'ar' ? 'costReferenceAr' : 'costReferenceGlobal')}</p></div>
  </div>`;
}

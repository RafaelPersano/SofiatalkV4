import React, { useState } from 'react';
import {
  formatBrl,
  formatTokenCount,
  LGPD_CONSENT_SUMMARY,
  LGPD_CURRENT_VERSION,
  SaasPlan,
} from '../utils/saasPlans';

interface LgpdConsentModalProps {
  plan: SaasPlan | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (plan: SaasPlan) => void;
}

const LgpdConsentModal: React.FC<LgpdConsentModalProps> = ({
  plan,
  busy,
  onCancel,
  onConfirm,
}) => {
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedLeadsResponsibility, setAcceptedLeadsResponsibility] = useState(false);

  if (!plan) return null;

  const canConfirm = acceptedPrivacy && acceptedLeadsResponsibility && !busy;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Termo de Consentimento LGPD para assinatura de pacote"
    >
      <div className="w-full max-w-lg rounded-2xl bg-gray-900 border border-emerald-500/40 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-950/70 to-gray-900 border-b border-gray-800 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              Conformidade LGPD · Lei nº 13.709/2018 (v{LGPD_CURRENT_VERSION})
            </div>
            <h3 className="text-base font-bold text-white mt-0.5">
              Confirmar Pacote {plan.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="text-gray-400 hover:text-white px-2 py-1 rounded-lg bg-gray-800/80 text-xs cursor-pointer"
          >
            Fechar
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs text-gray-300 leading-relaxed">
          <div className="rounded-xl bg-gray-800/70 border border-gray-700 p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-white">{plan.name}</div>
              <div className="text-[11px] text-gray-400">
                {formatTokenCount(plan.monthlyTokenLimit)} tokens/mês · {plan.monthlyRequestLimit.toLocaleString('pt-BR')} req. hosting · até {plan.maxAvatars} avatares
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-base font-bold text-emerald-300">
                {plan.priceBrlMonthly === 0 ? 'Grátis' : `${formatBrl(plan.priceBrlMonthly)}/mês`}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl bg-gray-950/70 border border-gray-800 p-3.5">
            <div>
              <span className="font-semibold text-white">Controlador dos Dados: </span>
              {LGPD_CONSENT_SUMMARY.controller}
            </div>
            <div>
              <span className="font-semibold text-white">Base Legal: </span>
              {LGPD_CONSENT_SUMMARY.legalBasis}
            </div>
            <div>
              <div className="font-semibold text-white mb-1">Finalidades do Tratamento:</div>
              <ul className="list-disc pl-4 space-y-1 text-gray-300">
                {LGPD_CONSENT_SUMMARY.purposes.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="pt-1 border-t border-gray-800 text-[11px] text-gray-400">
              {LGPD_CONSENT_SUMMARY.rights}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer select-none p-2.5 rounded-lg bg-gray-800/50 border border-gray-700/80 hover:border-emerald-500/50">
              <input
                type="checkbox"
                checked={acceptedPrivacy}
                onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                className="mt-0.5 accent-emerald-500 h-4 w-4 shrink-0 cursor-pointer"
              />
              <span className="text-gray-200">
                Li e concordo com a Política de Privacidade e o tratamento dos meus dados de conta, consumo real de tokens/hospedagem e interações de voz nos termos da LGPD (Lei nº 13.709/2018).
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer select-none p-2.5 rounded-lg bg-gray-800/50 border border-gray-700/80 hover:border-emerald-500/50">
              <input
                type="checkbox"
                checked={acceptedLeadsResponsibility}
                onChange={(e) => setAcceptedLeadsResponsibility(e.target.checked)}
                className="mt-0.5 accent-emerald-500 h-4 w-4 shrink-0 cursor-pointer"
              />
              <span className="text-gray-200">
                Comprometo-me a tratar com transparência e finalidade legítima os dados e Key Points captados pelos meus avatares compartilhados com clientes via WhatsApp e redes sociais.
              </span>
            </label>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-gray-950/90 border-t border-gray-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => onConfirm(plan)}
            className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-700 disabled:text-gray-500 text-white transition-colors cursor-pointer"
          >
            {busy ? 'Registrando aceite LGPD...' : 'Aceitar LGPD e Ativar Pacote'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default LgpdConsentModal;

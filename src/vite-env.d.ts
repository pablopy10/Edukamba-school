/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ONESIGNAL_APP_ID?: string;
  readonly VITE_ONESIGNAL_SAFARI_WEB_ID?: string;
  /** NIF da entidade produtora do software (SAF-T AO Header `ProductCompanyTaxID`), se ≠ NIF da escola emitente */
  readonly VITE_SAFT_PRODUCT_COMPANY_TAX_ID?: string;
  /** Número de validação AGT no Header SAF-T (`SoftwareValidationNumber`): `0` ou `NNN/AGT/AAAA` */
  readonly VITE_SAFT_SOFTWARE_VALIDATION_NUMBER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

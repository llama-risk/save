/**
 * GPOR Library Version and Schema Constants
 */

/** Current version of the GPOR library */
export const GPOR_VERSION = '0.1.0';

/** Current schema identifier */
export const GPOR_SCHEMA = 'gpor-v0';

/**
 * Validate that an attestation's version/schema is compatible with this library.
 * Throws if schema doesn't match or major version differs.
 *
 * @param schema - The schema string from the attestation (e.g. 'gpor-v0')
 * @param version - The version string from the attestation (e.g. '0.1.0')
 */
export function checkAttestationVersion(schema?: string, version?: string): void {
  if (schema && schema !== GPOR_SCHEMA) {
    throw new Error(
      `Incompatible attestation schema: "${schema}" (this library supports "${GPOR_SCHEMA}")`
    );
  }

  if (version) {
    const attMajor = version.split('.')[0];
    const libMajor = GPOR_VERSION.split('.')[0];
    if (attMajor !== libMajor) {
      throw new Error(
        `Incompatible attestation version: "${version}" (this library is v${GPOR_VERSION}, major version ${libMajor})`
      );
    }
  }
}

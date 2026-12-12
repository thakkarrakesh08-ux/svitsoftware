import type { CapacitorConfig } from '@capacitor/cli';

try {
	process.loadEnvFile();
} catch (error) {
	if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
}

const appId = process.env.CAPACITOR_APP_ID?.trim() || 'com.university.erp';
if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(appId)) {
	throw new Error('CAPACITOR_APP_ID must be a valid Android application ID.');
}

const configuredServerUrl = process.env.CAPACITOR_SERVER_URL?.trim();
let serverUrl: string | undefined;
if (configuredServerUrl) {
	let parsedUrl: URL;
	try {
		parsedUrl = new URL(configuredServerUrl);
	} catch {
		throw new Error('CAPACITOR_SERVER_URL must be a valid HTTPS origin.');
	}

	if (
		parsedUrl.protocol !== 'https:' ||
		parsedUrl.username ||
		parsedUrl.password ||
		parsedUrl.pathname !== '/' ||
		parsedUrl.search ||
		parsedUrl.hash
	) {
		throw new Error('CAPACITOR_SERVER_URL must be an HTTPS origin without credentials or a path.');
	}
	serverUrl = parsedUrl.origin;
}

const config: CapacitorConfig = {
	appId,
	appName: 'EduTrack ERP',
	webDir: 'capacitor-shell',
	...(serverUrl ? { server: { url: serverUrl } } : {})
};

export default config;

export const OASIS_PROG_ID = 'OasisBrowserHTML';
export const OASIS_APP_REG_NAME = 'OasisBrowser';
export const OASIS_CAPABILITIES_REL = `Software\\Clients\\StartMenuInternet\\${OASIS_APP_REG_NAME}\\Capabilities`;
export const OASIS_SETTINGS_URI = 'ms-settings:defaultapps';

export interface RegistryEntry {
  key: string;
  valueName: string | null;
  value: string;
}

export function buildLaunchCommand(executablePath: string): string {
  return `"${executablePath}" "%1"`;
}

export function buildDefaultBrowserRegistryEntries(executablePath: string): RegistryEntry[] {
  const command = buildLaunchCommand(executablePath);
  const icon = `"${executablePath}",0`;
  const base = `HKCU\\Software\\Classes\\${OASIS_PROG_ID}`;
  const client = `HKCU\\Software\\Clients\\StartMenuInternet\\${OASIS_APP_REG_NAME}`;
  return [
    { key: base, valueName: null, value: 'Oasis HTML Document' },
    { key: `${base}\\DefaultIcon`, valueName: null, value: icon },
    { key: `${base}\\shell\\open\\command`, valueName: null, value: command },
    { key: client, valueName: null, value: 'Оазис' },
    { key: `${client}\\Capabilities`, valueName: 'ApplicationName', value: 'Оазис' },
    {
      key: `${client}\\Capabilities`,
      valueName: 'ApplicationDescription',
      value: 'Оазис — спокойный модульный браузер',
    },
    { key: `${client}\\Capabilities`, valueName: 'ApplicationIcon', value: icon },
    {
      key: `${client}\\Capabilities\\URLAssociations\\http`,
      valueName: 'ProgId',
      value: OASIS_PROG_ID,
    },
    {
      key: `${client}\\Capabilities\\URLAssociations\\https`,
      valueName: 'ProgId',
      value: OASIS_PROG_ID,
    },
    {
      key: `${client}\\Capabilities\\FileAssociations`,
      valueName: '.htm',
      value: OASIS_PROG_ID,
    },
    {
      key: `${client}\\Capabilities\\FileAssociations`,
      valueName: '.html',
      value: OASIS_PROG_ID,
    },
    { key: `${client}\\shell\\open\\command`, valueName: null, value: command },
    {
      key: 'HKCU\\Software\\RegisteredApplications',
      valueName: OASIS_APP_REG_NAME,
      value: OASIS_CAPABILITIES_REL,
    },
    {
      key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Oasis.exe',
      valueName: null,
      value: `"${executablePath}"`,
    },
  ];
}

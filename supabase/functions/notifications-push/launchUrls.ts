/** O OneSignal rejeita `url` quando há destinos específicos por plataforma. */
export function oneSignalLaunchUrls(appUrl: string | null, spaPath: string | null) {
  if (!appUrl || !spaPath) return {};
  return {
    web_url: `${appUrl}${spaPath}`,
    app_url: `edukamba://${spaPath.replace(/^\//, "")}`,
  };
}

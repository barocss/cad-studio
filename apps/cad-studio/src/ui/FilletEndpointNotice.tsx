import type { FilletEndpoints } from '../app/filletEndpoints';
import { useStudioT } from '../i18n/StudioLocaleContext';

export function FilletEndpointNotice({locations}:{locations:FilletEndpoints}) {
 const t = useStudioT();
 return <div className="small muted" role="group" aria-label="Fillet endpoint locations">{'reason' in locations ? locations.reason : <><div>{t('solid.filletEndpoints.readOnlyTitle')}</div><div>{t('solid.filletEndpoints.startCoord', { coords: locations.start.join(', ') })}</div><div>{t('solid.filletEndpoints.endCoord', { coords: locations.end.join(', ') })}</div>{locations.stationProblem && <div>{locations.stationProblem}</div>}{locations.stations?.map(station=><div key={station.label}>{station.label}: ({station.at.join(', ')})</div>)}</>}</div>;
}

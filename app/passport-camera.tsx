/**
 * Old address of the ID photo camera. ID photo is now a mode of the one camera screen
 * (app/scan.tsx), so links here open that instead and keep the chosen size.
 */
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function PassportCameraRedirect() {
  const { size } = useLocalSearchParams<{ size?: string }>();
  return <Redirect href={{ pathname: '/scan', params: { mode: 'idphoto', size: size ?? 'passport' } }} />;
}

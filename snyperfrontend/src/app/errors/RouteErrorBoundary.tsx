import { useLocation, useNavigate, useRouteError } from 'react-router-dom';
import { AppErrorScreen } from './AppErrorScreen';

export function RouteErrorBoundary() {
  const error = useRouteError();
  const location = useLocation();
  const navigate = useNavigate();

  return <AppErrorScreen error={error} onRetry={() => navigate(location, { replace: true, state: location.state })} />;
}

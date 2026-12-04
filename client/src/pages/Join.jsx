import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { Spinner } from '../components/ui';

export default function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  useEffect(() => {
    api.post('/workspaces/join', { code }).then((r) => navigate(`/w/${r.data.workspace.id}`, { replace: true })).catch((e) => setError(errMsg(e)));
  }, [code, navigate]);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      {error ? (<><h1 className="text-xl font-bold">Could not join</h1><p className="text-mute">{error}</p><Link to="/" className="btn btn-primary mt-2">Go to your workspaces</Link></>) : (<><Spinner /><p className="text-mute">Joining workspace…</p></>)}
    </div>
  );
}

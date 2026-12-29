import type {User} from '@supabase/supabase-js';
import {ChevronRight, CreditCard, LogOut, ShieldCheck, UserRound, UserPlus} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Fox} from '../../components/ui/Fox';
import {Icon} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import './account.css';

interface Props {
  user:User; paid:boolean; busy:boolean; message:string;
  open:(route:Route)=>void; logout:()=>void; switchAccount:()=>void; close:()=>void;
}

export function AccountPanel({user,paid,busy,message,open,logout,switchAccount,close}:Props) {
  const display = user.user_metadata.display_name;
  const name = typeof display === 'string' && display.trim() || user.email?.split('@')[0] || 'Personal account';
  return <Dialog open title="Your account" onClose={close} busy={busy} size="sm">
    <div className="account-panel">
      <section className="account-identity" aria-label="Signed in">
        <div>
          <span className="account-tier">{paid ? 'Premium' : 'Free'}</span>
          <strong dir="auto">{name}</strong>
          {user.email && <span dir="auto">{user.email}</span>}
        </div>
        <Fox pose="working" size={100}/>
      </section>
      <div className="account-tools">
        <button type="button" disabled={busy} onClick={()=>open({view:'settings',section:'profile'})}><Icon as={UserRound}/>Profile</button>
        <button type="button" disabled={busy} onClick={()=>open({view:'settings',section:'mfa'})}><Icon as={ShieldCheck}/>Security</button>
      </div>
      <button type="button" className="account-plan" onClick={()=>open({view:'premium'})} disabled={busy}>
        <Icon as={CreditCard} size={20}/><span>{paid ? 'Your plan' : 'Compare plans'}</span>{paid && <Icon as={ChevronRight} size={17}/>}
      </button>
      <button type="button" className="account-plan" disabled={busy} onClick={switchAccount}>
        <Icon as={UserPlus}/><span>Use another account</span><Icon as={ChevronRight} size={17}/>
      </button>
      <button type="button" className="button danger block" disabled={busy} onClick={logout}>
        <Icon as={LogOut} size={18}/>{busy ? 'Logging out…' : 'Log out'}
      </button>
      {message && <p role="alert" className="field-error">{message}</p>}
    </div>
  </Dialog>;
}

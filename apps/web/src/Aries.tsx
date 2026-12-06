import {useEffect,useRef} from 'react';
import {mountMascot} from '../../../src/mascot';

export function Aries(){
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!host.current)return;
    const mascot=mountMascot(host.current);
    mascot.play('welcome');
    return ()=>mascot.dispose();
  },[]);
  return <div ref={host} className="aries"/>;
}

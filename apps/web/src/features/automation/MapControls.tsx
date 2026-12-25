import {ChevronDown, List, Maximize, Minus, Plus, Redo2, Undo2, Workflow} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {useMapView} from './useMapView';

export type PlanView = 'map' | 'list';
interface History { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean }

export function MapControls({flow, onFlows, view, setView, history, zoom, busy}: {
  flow: string; onFlows: (() => void) | undefined; view: PlanView; setView: (view: PlanView) => void; history: History | undefined;
  zoom: ReturnType<typeof useMapView>; busy: boolean;
}) {
  const other = view === 'map' ? 'list' : 'map';
  return <div className="map-controls" role="group" aria-label="Plan tools" inert={busy}>
    <span className="map-tools">{onFlows && <button type="button" className="map-flow" aria-haspopup="dialog" onClick={onFlows}><span className="visually-hidden">Ready-made flows, </span>{flow}<Icon as={ChevronDown} size={16}/></button>}
    <button type="button" className="map-tool" aria-label={'Show as ' + other} title={'Show as ' + other} onClick={() => setView(other)}><Icon as={other === 'list' ? List : Workflow} size={18}/></button>
    {history && <>
      <button type="button" className="map-tool" aria-label="Undo" title="Undo" disabled={!history.canUndo} onClick={history.undo}><Icon as={Undo2} size={18}/></button>
      <button type="button" className="map-tool" aria-label="Redo" title="Redo" disabled={!history.canRedo} onClick={history.redo}><Icon as={Redo2} size={18}/></button>
    </>}</span>
    {view === 'map' && (zoom.large || zoom.zoom !== 1) && <span className="map-zoom" role="group" aria-label="Zoom">
      <button type="button" className="map-tool" aria-label="Zoom out" title="Zoom out" onClick={() => zoom.zoomTo(zoom.zoom - .2)}><Icon as={Minus} size={18}/></button>
      <button type="button" className="map-tool" aria-label={zoom.fitted && zoom.zoom !== 1 ? 'Actual size' : 'Fit'} title={zoom.fitted && zoom.zoom !== 1 ? 'Actual size' : 'Fit'}
        onClick={() => zoom.fitted ? zoom.zoomTo(1) : zoom.fit()}><Icon as={Maximize} size={17}/></button>
      <button type="button" className="map-tool" aria-label="Zoom in" title="Zoom in" onClick={() => zoom.zoomTo(zoom.zoom + .2)}><Icon as={Plus} size={18}/></button>
    </span>}
  </div>;
}

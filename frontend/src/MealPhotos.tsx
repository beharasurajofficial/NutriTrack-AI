import React,{useEffect,useState} from "react";
import {request} from "./api";
interface Photo {id:string;uploadedAt:string;expiresAt:string;mealId:string|null;mealName:string|null}
export function MealPhotos({refresh,onSessionExpired}:{refresh:number;onSessionExpired:(message?:string)=>void}){
  const [open,setOpen]=useState(false);
  const [photos,setPhotos]=useState<Photo[]|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{if(!open)return;const controller=new AbortController();setError("");request<Photo[]>("/api/v1/analyses/photos",{signal:controller.signal}).then(result=>{if(!controller.signal.aborted)setPhotos(result)}).catch(failure=>{if(controller.signal.aborted)return;if(failure.status===401)onSessionExpired(failure.message);else setError("Meal photos could not load.");});return()=>controller.abort();},[open,refresh,onSessionExpired]);
  return <details className="card photo-gallery" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Uploaded meal photos</summary><p className="muted">Photos from your phone and this device. Saved meal photos are available for up to 30 days; unconfirmed drafts expire after 24 hours.</p>
    {error&&<p role="alert">{error}</p>}{open&&!photos&&!error&&<p>Loading photos…</p>}
    {open&&photos?.length===0&&<p className="muted">No available photos yet.</p>}
    {open&&photos&&<div className="photo-grid">{photos.map(photo=><article key={photo.id} className="photo-tile"><a href={"/api/v1/analyses/"+photo.id+"/image"} target="_blank" rel="noreferrer"><img src={"/api/v1/analyses/"+photo.id+"/image"} loading="lazy" alt={photo.mealName??"Uploaded meal photo"} /></a><strong>{photo.mealName??"Unconfirmed photo"}</strong><span>{new Date(photo.uploadedAt).toLocaleDateString()}</span></article>)}</div>}
  </details>;
}

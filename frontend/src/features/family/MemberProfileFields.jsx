import React, { useEffect, useRef, useState } from 'react';
import './member-fields.css';
const genders = ['Female','Male','Non-binary','Other','Prefer not to say','Unknown'];
const maritalStatuses = ['Single','Married','Separated','Divorced','Widowed','Civil partnership','In a relationship','Other','Prefer not to say','Unknown'];
const nationalities = [
  'Afghan','Albanian','Algerian','American','Andorran','Angolan','Antiguan and Barbudan','Argentine','Armenian','Australian','Austrian','Azerbaijani',
  'Bahamian','Bahraini','Bangladeshi','Barbadian','Belarusian','Belgian','Belizean','Beninese','Bhutanese','Bolivian','Bosnian and Herzegovinian','Botswanan','Brazilian','British','Bruneian','Bulgarian','Burkinabe','Burmese','Burundian',
  'Cabo Verdean','Cambodian','Cameroonian','Canadian','Central African','Chadian','Chilean','Chinese','Colombian','Comorian','Congolese (DR Congo)','Congolese (Republic of the Congo)','Costa Rican','Croatian','Cuban','Cypriot','Czech',
  'Danish','Djiboutian','Dominican (Dominica)','Dominican (Dominican Republic)','Dutch',
  'Ecuadorian','Egyptian','Emirati','Equatorial Guinean','Eritrean','Estonian','Swazi','Ethiopian',
  'Fijian','Filipino','Finnish','French',
  'Gabonese','Gambian','Georgian','German','Ghanaian','Greek','Grenadian','Guatemalan','Guinean','Guinea-Bissauan','Guyanese',
  'Haitian','Honduran','Hungarian',
  'Icelandic','Indian','Indonesian','Iranian','Iraqi','Irish','Israeli','Italian','Ivorian',
  'Jamaican','Japanese','Jordanian','Kazakh','Kenyan','I-Kiribati','Kosovar','Kuwaiti','Kyrgyz',
  'Lao','Latvian','Lebanese','Mosotho','Liberian','Libyan','Liechtensteiner','Lithuanian','Luxembourgish',
  'Malagasy','Malawian','Malaysian','Maldivian','Malian','Maltese','Marshallese','Mauritanian','Mauritian','Mexican','Micronesian','Moldovan','Monegasque','Mongolian','Montenegrin','Moroccan','Mozambican',
  'Namibian','Nauruan','Nepalese','New Zealander','Nicaraguan','Nigerien','Nigerian','Ni-Vanuatu','North Korean','North Macedonian','Norwegian',
  'Omani','Pakistani','Palauan','Palestinian','Panamanian','Papua New Guinean','Paraguayan','Peruvian','Polish','Portuguese',
  'Qatari','Romanian','Russian','Rwandan',
  'Kittitian and Nevisian','Saint Lucian','Vincentian','Salvadoran','Samoan','San Marinese','Sao Tomean','Saudi','Senegalese','Serbian','Seychellois','Sierra Leonean','Singaporean','Slovak','Slovenian','Solomon Islander','Somali','South African','South Korean','South Sudanese','Spanish','Sri Lankan','Sudanese','Surinamese','Swedish','Swiss','Syrian',
  'Taiwanese','Tajik','Tanzanian','Thai','Timorese','Togolese','Tongan','Trinidadian and Tobagonian','Tunisian','Turkish','Turkmen','Tuvaluan',
  'Ugandan','Ukrainian','Uruguayan','Uzbek','Vatican citizen','Venezuelan','Vietnamese','Yemeni','Zambian','Zimbabwean',
].sort((a,b)=>a.localeCompare(b)).concat(['Dual nationality','Stateless','Other','Prefer not to say','Unknown']);
const tagKeys = new Set(['education','occupation','languages','interests']);
function tagsOf(value) { return Array.isArray(value) ? value : typeof value === 'string' && value.trim() ? [value.trim()] : []; }

export function MemberTagInput({ label, value, onChange }) {
  const [draft,setDraft]=useState(''), [error,setError]=useState('');const input=useRef(null);const tags=tagsOf(value);
  useEffect(()=>{setDraft('');setError('');input.current?.setCustomValidity('');},[value]);
  function add(text=draft) {
    if (!text.trim()) return;
    const next=[...tags],seen=new Set(tags.map(tag=>tag.toLowerCase()));
    for(const part of text.split(/[,;\n\r\t]+/)) {const tag=part.trim().normalize('NFC');if(tag&&!seen.has(tag.toLowerCase())){next.push(tag);seen.add(tag.toLowerCase());}}
    const problem=next.length>50?'Use up to 50 tags.':next.some(tag=>tag.length>1000)||next.join('').length>10000?'Tags are too long.':'';
    if(problem){setError(problem);input.current?.setCustomValidity(problem);return;}
    onChange(next);setDraft('');setError('');input.current?.setCustomValidity('');
  }
  return <div className='family-tag-field'><label>{label}<input ref={input} aria-label={'Member '+label.toLowerCase()} value={draft} maxLength={1000} placeholder='Type a tag, then Enter or comma' onChange={event=>{setDraft(event.target.value);setError('');event.target.setCustomValidity('');}} onBlur={()=>add()} onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Enter'||event.key===','){event.preventDefault();add();}}} onPaste={event=>{const text=event.clipboardData.getData('text/plain');if(/[,;\n\r\t]/.test(text)){event.preventDefault();add(draft+text);}}}/></label>
    <div className='family-tag-list' aria-label={label+' tags'}>{tags.map((tag,index)=><span className='family-tag' key={index} title={tag}>{tag}<button type='button' aria-label={'Remove '+tag+' from '+label.toLowerCase()} onClick={()=>onChange(tags.filter((_,i)=>i!==index))}>×</button></span>)}</div>
    <button className='family-tag-add' type='button' aria-label={'Add '+label.toLowerCase()+' tag'} onClick={()=>add()}>Add tag</button>{error&&<small role='alert'>{error}</small>}
  </div>;
}
function MemberSelect({ label, value, options, onChange }) {
  return <label>{label}<select aria-label={'Member '+label.toLowerCase()} value={value||''} onChange={event=>onChange(event.target.value)}><option value=''>Choose {label.toLowerCase()}</option>{value&&!options.includes(value)&&<option value={value}>{value} (saved value)</option>}{options.map(option=><option key={option} value={option}>{option}</option>)}</select></label>;
}
export default function MemberProfileFields({ profile, onChange }) {
  return <>{['first_name','middle_name','last_name','maiden_name','alternative_names','gender','birth_date','birth_place','nationality','marital_status','death_date','death_place','occupation','education','languages','phones','emails','interests'].map(key=>{
    const label=key.replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
    if(tagKeys.has(key))return <MemberTagInput key={key} label={label} value={profile[key]} onChange={value=>onChange(key,value)}/>;
    if(['gender','marital_status','nationality'].includes(key))return <MemberSelect key={key} label={label} value={profile[key]} options={key==='gender'?genders:key==='marital_status'?maritalStatuses:nationalities} onChange={value=>onChange(key,value)}/>;
    return <label key={key}>{label}{key==='first_name'?' *':''}<input aria-label={'Member '+key.replaceAll('_',' ')} type={key.endsWith('_date')?'date':'text'} required={key==='first_name'} maxLength={1000} value={profile[key]||''} onChange={event=>onChange(key,event.target.value)}/></label>;
  })}</>;
}

// Runs in the decoder worker only. Raw FFmpeg stderr is never transferred.
// Closed categories, not excerpts: no filename, metadata or audio content.
globalThis.createFfmpegErrorCollector=function(){
 const categories=new Set();
 let lines=0;
 function observe(event){
  if(event?.type!=='stderr'||typeof event.message!=='string'||!event.message.trim())return;
  lines=Math.min(10000,lines+1);
  const s=event.message.slice(0,4096);
  if(/protocol .*not on whitelist|protocol not found|unsafe file name/i.test(s))categories.add('input-protocol');
  else if(/decoder .*not found|unknown decoder|unsupported codec|decoding requested, but no decoder|codec .*not supported/i.test(s))categories.add('unsupported-codec');
  else if(/matches no streams|does not contain any stream|no audio stream/i.test(s))categories.add('missing-audio');
  else if(/cannot allocate memory|out of memory|allocation failed/i.test(s))categories.add('memory');
  else if(/unrecognized option|option .*not found|error parsing (global )?options|invalid argument.*option/i.test(s))categories.add('command-option');
  else if(/input[/]output error|permission denied|no such file or directory|error reading|error opening input|error writing/i.test(s))categories.add('io');
  // These are specific MPEG audio syntax/bit-reservoir errors from
  // libavcodec/mpegaudiodec_template.c, not generic decoder failures.
  else if(/^\s*\[(?:mp3(?:float|adu(?:float)?|on4(?:float)?)?|mp[12](?:float)?) @ 0x[0-9a-f]+\]\s+(?:invalid (?:old|new) backstep -?[0-9]+|invalid block type|incomplete frame|packet is too small)\s*$/i.test(s))categories.add('damaged-frame');
  else if(/header missing|invalid frame|big_values too big|error (while )?decoding|error processing packet in decoder|error submitting (a )?packet|corrupt(ed)? (input )?(packet|frame)|invalid (audio|mpeg) header|overread|invalid huffman|invalid side information/i.test(s))categories.add('damaged-frame');
  else if(/task finished with error code|terminating thread with return code|conversion failed/i.test(s))categories.add('other');
  else if(/invalid data found when processing input|could not find codec parameters|moov atom not found|failed to read frame size|end of file/i.test(s))categories.add('invalid-container');
  else categories.add('other');
 }
 function snapshot(){return {details:[...categories].sort(),errorLines:lines}}
 return {observe,snapshot};
};

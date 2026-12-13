export const colors=['#106e66','#3166ac','#c06929','#824b94','#b84362','#566e31','#0b879a','#614844'];
export const theme=(unit,title='')=>({
 paper_bgcolor:'#ffffff',plot_bgcolor:'#fff',font:{family:'Arial, PingFang SC, sans-serif',size:13,color:'#233e49'},
 hovermode:'x unified',title:{text:title,font:{size:16}},margin:{l:56,t:54,r:35,b:80},
 legend:{orientation:'h',y:-.24},xaxis:{type:'category',automargin:true,showgrid:false,tickangle:-35},
 yaxis:{title:{text:unit},automargin:true,gridcolor:'#e2ebe9',zerolinecolor:'#afc1c3'}
});
export const line=(name,x,y,i)=>({name,x,y,type:'scatter',mode:'lines+markers',connectgaps:false,
 line:{color:colors[i%colors.length],width:2.4},marker:{size:6},hovertemplate:'%{y:,.2f}<extra></extra>'});
export const plot=(host,data,layout)=>Plotly.react(host,data,layout,{responsive:true,displaylogo:false,displayModeBar:false});

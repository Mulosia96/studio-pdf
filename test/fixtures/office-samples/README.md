# Campioni Office per i test d'interoperabilità

Questi file pubblici e non riservati sono bloccati a commit specifici e usati solo dai test di importazione. Non sono esempi forniti dagli utenti.

| File | Origine | Copertura |
|---|---|---|
| `microsoft-sample-rich-content.docx` | [OfficeDev/Office-Add-in-samples, commit `1949ed75`](https://github.com/OfficeDev/Office-Add-in-samples/blob/1949ed75bb19b9aaab4c37267e87598b398f1c3c/Samples/word-add-in-get-set-edit-openxml/C%23/WD_OpenXML_js/SampleDoc.docx) | Testo con stili, intestazioni, immagine, casella WordArt, forma, controllo contenuto, tabelle, SmartArt e grafico. |
| `microsoft-sales-template.xlsx` | [OfficeDev/Office-Add-in-samples, commit `1949ed75`](https://github.com/OfficeDev/Office-Add-in-samples/blob/1949ed75bb19b9aaab4c37267e87598b398f1c3c/Samples/excel-insert-file/SalesTemplate.xlsx) | Più fogli, contenuti e formattazione; il lettore segnala parti avanzate da ricostruire. |
| `openxml-2d-area-chart.pptx` | [dotnet/Open-XML-SDK, commit `431ab05c`](https://github.com/dotnet/Open-XML-SDK/blob/431ab05cf160248cc3885a4a766026d4f8243792/test/DocumentFormat.OpenXml.Tests.Assets/assets/TestDataStorage/O14ISOStrict/Graphics/2D%20Area-O12-PPT-Charts.pptx) | PPTX Strict a 4:3 con tre diapositive e grafici; i grafici e il formato non panoramico devono essere segnalati. |

## Integrità

SHA-256:

```text
34D32914A785A18C84F244F3F7117DC5DD9BFA39DB335B37AE16B8D16F4F5607  microsoft-sample-rich-content.docx
9561A859B5BF90B4016FA707F667C77315E0BFD53FB02377DC9A73D64E986A8F  microsoft-sales-template.xlsx
36B0CF11905BB3A0C58A415A06968466F15BA13960B4CEEED526152EA8BB7B5B  openxml-2d-area-chart.pptx
```

## Licenze dei campioni

I primi due file provengono dal repository OfficeDev, distribuito con licenza MIT e copyright Microsoft Corporation. Il terzo proviene dal repository Open XML SDK, distribuito con licenza MIT e copyright .NET Foundation and Contributors. I relativi avvisi di licenza sono riportati qui per accompagnare le copie incluse.

```text
MIT License

Copyright (c) Microsoft Corporation
Copyright (c) .NET Foundation and Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

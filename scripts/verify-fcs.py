"""Compare every raw measurement against an independently parsed FCS dataset."""
import hashlib
import json
import struct
import sys
import flowio

run = json.load(open(sys.argv[1]))
path = sys.argv[2]
dataset = flowio.FlowData(path)
channels = ['Time', 'FSC-A', 'FSC-H', 'SSC-A', 'V450', 'V525', 'B530', 'B585']
if run['version'] >= 2: channels.append('FSC-W')
assert dataset.pnn_labels == channels, dataset.pnn_labels
assert dataset.event_count == len(run['events']) == 10000
assert dataset.text['synthetic'] == 'TRUE'
assert dataset.text['datatype'] == 'F' and dataset.text['timestep'] == '1'
assert dataset.text['spillover'].split(',')[:5] == ['4', 'V450','V525','B530','B585']
spill = list(map(float,dataset.text['spillover'].split(',')[5:]))
ab,ba,cd,dc = run['snapshot']['analysis']['compensation']['spill']
assert spill == [1,ab,0,0,ba,1,0,0,0,0,1,cd,0,0,dc,1]
for index, event in enumerate(run['events']):
    raw = [event['blueAt']] + [event['raw'][ch] for ch in channels[1:]]
    row_format = '<' + str(len(channels)) + 'f'
    expected = struct.unpack(row_format,struct.pack(row_format,*raw))
    actual = tuple(dataset.events[index*len(channels):(index+1)*len(channels)])
    assert expected == actual, (event['id'],expected,actual)
print(json.dumps(dict(result='PASS',reader='FlowIO '+flowio.__version__,channels=channels,
    events=dataset.event_count,compared_values=len(dataset.events),maximum_float32_error=0,
    sha256_fcs=hashlib.sha256(open(path,'rb').read()).hexdigest()),indent=2))
